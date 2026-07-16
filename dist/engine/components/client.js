import { EventKind } from "../../types/events.js";
import { ComponentType } from "../../types/components.js";
import { RetryStrategyType, TrafficPatternType, } from "../../types/configs.js";
/**
 * Client component: generates traffic and handles retry logic.
 *
 * Supports four traffic patterns (open-loop, closed-loop, ramping, burst)
 * and four retry strategies (none, fixed-n, token-bucket, circuit-breaker).
 *
 * Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 10.1
 */
export class Client {
    id;
    type = ComponentType.CLIENT;
    config;
    clientConfig;
    // Closed-loop state
    inFlightCount = 0;
    // Token-bucket state
    tokenBucketTokens = 0;
    // Circuit-breaker state: sliding window of (time, isFailure) entries
    circuitBreakerWindow = [];
    // Metrics counters
    completedCount = 0;
    failedCount = 0;
    retriedCount = 0;
    timedOutCount = 0;
    // Track in-flight work unit IDs (for timeout detection)
    pendingWorkUnits = new Set();
    // Track work units that have already been resolved (by timeout or response).
    // Pruned when the corresponding timeout fires (the last possible event for a given ID).
    resolvedWorkUnits = new Set();
    // Track whether initial events have been generated (for start)
    started = false;
    constructor(id, clientConfig) {
        this.id = id;
        this.clientConfig = clientConfig;
        this.config = { type: ComponentType.CLIENT, ...clientConfig };
        // Initialize token bucket to full capacity
        if (clientConfig.retryStrategy.type === RetryStrategyType.TOKEN_BUCKET) {
            this.tokenBucketTokens = clientConfig.retryStrategy.capacity;
        }
    }
    /**
     * Generate initial events to kick off traffic generation.
     * Called when the simulation starts. Schedules the first arrival(s)
     * at this client based on the traffic pattern.
     */
    generateInitialEvents(context) {
        if (this.started)
            return [];
        this.started = true;
        const pattern = this.clientConfig.trafficPattern;
        const events = [];
        switch (pattern.type) {
            case TrafficPatternType.OPEN_LOOP: {
                // Schedule first self-arrival; subsequent ones are chained in handleEvent
                const rate = this.getOpenLoopRate(context.currentTime, pattern);
                const interArrival = rate > 0
                    ? this.exponentialSample(1 / rate, context)
                    : 0.001;
                events.push(this.createSelfArrival(context.currentTime + interArrival, context));
                break;
            }
            case TrafficPatternType.CLOSED_LOOP: {
                // Start maxConcurrency work units immediately
                const count = pattern.maxConcurrency;
                for (let i = 0; i < count; i++) {
                    events.push(this.createSelfArrival(context.currentTime, context));
                }
                break;
            }
            case TrafficPatternType.RAMPING: {
                // Schedule first self-arrival based on startRate
                if (pattern.startRate > 0) {
                    const interArrival = this.exponentialSample(1 / pattern.startRate, context);
                    events.push(this.createSelfArrival(context.currentTime + interArrival, context));
                }
                else {
                    // Start rate is 0, schedule a small delay then check
                    events.push(this.createSelfArrival(context.currentTime + 0.001, context));
                }
                break;
            }
            case TrafficPatternType.BURST: {
                // Schedule all burst work units at atTime
                for (let i = 0; i < pattern.count; i++) {
                    events.push(this.createSelfArrival(pattern.atTime, context));
                }
                break;
            }
        }
        return events;
    }
    /**
     * Handle an incoming event.
     *
     * 'arrival' at self: generate a work unit and send it downstream, then
     *   schedule the next self-arrival based on traffic pattern.
     * 'departure' at self: response from downstream — record latency, handle
     *   retry logic, and for closed-loop generate next request.
     */
    handleEvent(event, context) {
        const events = [];
        if (event.kind === EventKind.ARRIVAL && event.targetComponentId === this.id) {
            // This is a "generate traffic" trigger
            events.push(...this.handleGenerateTraffic(event, context));
        }
        else if (event.kind === EventKind.DEPARTURE && event.targetComponentId === this.id) {
            // This is a response coming back from downstream
            events.push(...this.handleResponse(event, context));
        }
        else if (event.kind === EventKind.TIMEOUT && event.targetComponentId === this.id) {
            // Timeout for an in-flight work unit
            events.push(...this.handleTimeout(event, context));
        }
        return events;
    }
    /**
     * Resolve the downstream target component ID.
     * Uses the explicit targetComponentId if set, otherwise the first downstream connection.
     */
    getTargetId(context) {
        if (this.clientConfig.targetComponentId) {
            return this.clientConfig.targetComponentId;
        }
        const downstream = context.getDownstream(this.id);
        return downstream[0] ?? '';
    }
    /**
     * Handle a "generate traffic" arrival at this client.
     * Creates a new WorkUnit and sends it to the target component.
     * Schedules the next self-arrival based on traffic pattern.
     */
    handleGenerateTraffic(_event, context) {
        const events = [];
        const pattern = this.clientConfig.trafficPattern;
        // For closed-loop, check concurrency limit
        if (pattern.type === TrafficPatternType.CLOSED_LOOP) {
            if (this.inFlightCount >= pattern.maxConcurrency) {
                return events; // Drop — at concurrency limit
            }
        }
        // Track in-flight for all patterns
        this.inFlightCount++;
        // Create a new work unit and send it downstream
        const workUnit = this.createWorkUnit(context.currentTime, context);
        this.pendingWorkUnits.add(workUnit.id);
        events.push({
            id: context.nextId(),
            timestamp: context.currentTime,
            targetComponentId: this.getTargetId(context),
            workUnit,
            kind: EventKind.ARRIVAL,
        });
        // Schedule a timeout event if configured
        const timeout = this.clientConfig.timeout ?? 1;
        if (timeout > 0) {
            const timeoutEvent = {
                id: context.nextId(),
                timestamp: context.currentTime + timeout,
                targetComponentId: this.id,
                workUnit: { ...workUnit },
                kind: EventKind.TIMEOUT,
            };
            context.scheduleEvent(timeoutEvent);
        }
        // Schedule next self-arrival based on traffic pattern
        // (burst and closed-loop don't chain self-arrivals here)
        if (pattern.type === TrafficPatternType.OPEN_LOOP) {
            const rate = this.getOpenLoopRate(context.currentTime, pattern);
            if (rate > 0) {
                const interArrival = this.exponentialSample(1 / rate, context);
                events.push(this.createSelfArrival(context.currentTime + interArrival, context));
            }
            else {
                events.push(this.createSelfArrival(context.currentTime + 0.001, context));
            }
        }
        else if (pattern.type === TrafficPatternType.RAMPING) {
            const currentRate = this.getRampingRate(context.currentTime, pattern);
            if (currentRate > 0) {
                const interArrival = this.exponentialSample(1 / currentRate, context);
                const nextTime = context.currentTime + interArrival;
                // Only schedule if within the ramping duration
                if (nextTime <= pattern.duration) {
                    events.push(this.createSelfArrival(nextTime, context));
                }
            }
        }
        // burst: no chaining — all events are pre-scheduled
        // closed-loop: next request is generated on completion (departure)
        return events;
    }
    /**
     * Handle a response (departure) coming back from downstream.
     * Records latency, applies retry strategy on failure, and for
     * closed-loop generates the next request.
     */
    handleResponse(_event, context) {
        const events = [];
        const workUnit = _event.workUnit;
        const pattern = this.clientConfig.trafficPattern;
        // Response for a work unit we're no longer tracking (e.g., timed out).
        // Still record latency for observability — the server did complete the work —
        // but don't modify tracking state (inFlightCount, completedCount) since the
        // timeout already handled that.
        if (!this.pendingWorkUnits.has(workUnit.id)) {
            if (!workUnit.metadata['failed']) {
                const latency = context.currentTime - workUnit.createdAt;
                context.recordMetric(this.id, 'latency', latency, context.currentTime);
            }
            this.resolvedWorkUnits.delete(workUnit.id);
            return events;
        }
        // If this work unit was already resolved (e.g. by timeout), ignore the late response
        if (this.resolvedWorkUnits.has(workUnit.id)) {
            return events;
        }
        this.resolvedWorkUnits.add(workUnit.id);
        this.pendingWorkUnits.delete(workUnit.id);
        const isSuccess = !workUnit.metadata['failed'];
        if (isSuccess) {
            // Record end-to-end latency (Req 10.1)
            const latency = context.currentTime - workUnit.createdAt;
            context.recordMetric(this.id, 'latency', latency, context.currentTime);
            this.completedCount++;
            this.inFlightCount--;
            // Token-bucket: deposit tokens on success (Req 4.3)
            if (this.clientConfig.retryStrategy.type === RetryStrategyType.TOKEN_BUCKET) {
                const strategy = this.clientConfig.retryStrategy;
                this.tokenBucketTokens = Math.min(strategy.capacity, this.tokenBucketTokens + strategy.depositAmount);
            }
            // Circuit-breaker: record success in window
            if (this.clientConfig.retryStrategy.type === RetryStrategyType.CIRCUIT_BREAKER) {
                this.circuitBreakerWindow.push({ time: context.currentTime, isFailure: false });
                this.pruneCircuitBreakerWindow(context.currentTime);
            }
            // Closed-loop: generate next request (Req 3.2)
            if (pattern.type === TrafficPatternType.CLOSED_LOOP) {
                const thinkTime = pattern.thinkTime;
                events.push(this.createSelfArrival(context.currentTime + thinkTime, context));
            }
        }
        else {
            // Failure path
            this.failedCount++;
            // Circuit-breaker: record failure in window
            if (this.clientConfig.retryStrategy.type === RetryStrategyType.CIRCUIT_BREAKER) {
                this.circuitBreakerWindow.push({ time: context.currentTime, isFailure: true });
                this.pruneCircuitBreakerWindow(context.currentTime);
            }
            // Apply retry strategy
            const retryEvents = this.applyRetryStrategy(workUnit, context);
            if (retryEvents.length > 0) {
                // Retrying — work unit stays in-flight (don't decrement)
                events.push(...retryEvents);
            }
            else {
                // No retry — work unit is done
                this.inFlightCount--;
                // For closed-loop, generate next request
                if (pattern.type === TrafficPatternType.CLOSED_LOOP) {
                    const thinkTime = pattern.thinkTime;
                    events.push(this.createSelfArrival(context.currentTime + thinkTime, context));
                }
            }
        }
        return events;
    }
    /**
     * Handle a timeout event for an in-flight work unit.
     * If the work unit is still pending, treat it as a failure and apply retry logic.
     */
    handleTimeout(event, context) {
        const events = [];
        const workUnit = event.workUnit;
        // If the work unit already completed (response arrived before timeout), ignore.
        // The timeout is the last possible event for this ID, so prune from resolvedWorkUnits.
        if (this.resolvedWorkUnits.has(workUnit.id)) {
            this.resolvedWorkUnits.delete(workUnit.id);
            return events;
        }
        this.resolvedWorkUnits.add(workUnit.id);
        this.pendingWorkUnits.delete(workUnit.id);
        this.timedOutCount++;
        this.failedCount++;
        const pattern = this.clientConfig.trafficPattern;
        // Circuit-breaker: record failure
        if (this.clientConfig.retryStrategy.type === RetryStrategyType.CIRCUIT_BREAKER) {
            this.circuitBreakerWindow.push({ time: context.currentTime, isFailure: true });
            this.pruneCircuitBreakerWindow(context.currentTime);
        }
        // Apply retry strategy
        const retryEvents = this.applyRetryStrategy(workUnit, context);
        if (retryEvents.length > 0) {
            events.push(...retryEvents);
        }
        else {
            // No retry — work unit is done
            this.inFlightCount--;
            if (pattern.type === TrafficPatternType.CLOSED_LOOP) {
                const thinkTime = pattern.thinkTime;
                events.push(this.createSelfArrival(context.currentTime + thinkTime, context));
            }
        }
        return events;
    }
    /**
     * Apply the configured retry strategy to a failed work unit.
     * Returns events to schedule if a retry should happen, empty array otherwise.
     */
    applyRetryStrategy(workUnit, context) {
        const strategy = this.clientConfig.retryStrategy;
        switch (strategy.type) {
            case RetryStrategyType.NONE:
                // Req 4.1: no retry
                return [];
            case RetryStrategyType.FIXED_N: {
                // Req 4.2: retry up to maxRetries
                if (workUnit.retryCount < strategy.maxRetries) {
                    workUnit.retryCount++;
                    this.retriedCount++;
                    return this.createRetryEvents(workUnit, context);
                }
                return [];
            }
            case RetryStrategyType.TOKEN_BUCKET: {
                // Req 4.3, 4.4: consume one token per retry
                if (this.tokenBucketTokens >= 1) {
                    this.tokenBucketTokens -= 1;
                    workUnit.retryCount++;
                    this.retriedCount++;
                    return this.createRetryEvents(workUnit, context);
                }
                return [];
            }
            case RetryStrategyType.CIRCUIT_BREAKER: {
                // Req 4.5, 4.6: check failure rate in sliding window and retry limit
                if (workUnit.retryCount >= strategy.maxRetries) {
                    return [];
                }
                this.pruneCircuitBreakerWindow(context.currentTime);
                const failureRate = this.getCircuitBreakerFailureRate();
                if (failureRate < strategy.failureThreshold) {
                    // Circuit is closed — allow retry
                    workUnit.retryCount++;
                    this.retriedCount++;
                    return this.createRetryEvents(workUnit, context);
                }
                // Circuit is open — drop
                return [];
            }
        }
    }
    /**
     * Create retry events: send the work unit downstream again and schedule a timeout.
     */
    createRetryEvents(workUnit, context) {
        // Create a new work unit ID for the retry so that stale responses from the
        // original (pre-timeout) request are correctly ignored. The new ID is tracked
        // independently; the old ID remains in resolvedWorkUnits to catch its timeout.
        const retryWorkUnit = {
            ...workUnit,
            id: context.nextId(),
        };
        this.pendingWorkUnits.add(retryWorkUnit.id);
        const events = [{
                id: context.nextId(),
                timestamp: context.currentTime,
                targetComponentId: this.getTargetId(context),
                workUnit: retryWorkUnit,
                kind: EventKind.ARRIVAL,
            }];
        // Schedule timeout for the retry
        const timeout = this.clientConfig.timeout ?? 1;
        if (timeout > 0) {
            const timeoutEvent = {
                id: context.nextId(),
                timestamp: context.currentTime + timeout,
                targetComponentId: this.id,
                workUnit: { ...retryWorkUnit },
                kind: EventKind.TIMEOUT,
            };
            context.scheduleEvent(timeoutEvent);
        }
        return events;
    }
    /**
     * Prune circuit-breaker sliding window entries older than windowSize.
     */
    pruneCircuitBreakerWindow(currentTime) {
        if (this.clientConfig.retryStrategy.type !== RetryStrategyType.CIRCUIT_BREAKER)
            return;
        const windowSize = this.clientConfig.retryStrategy.windowSize;
        const cutoff = currentTime - windowSize;
        this.circuitBreakerWindow = this.circuitBreakerWindow.filter(e => e.time >= cutoff);
    }
    /**
     * Get the current failure rate from the circuit-breaker sliding window.
     */
    getCircuitBreakerFailureRate() {
        if (this.circuitBreakerWindow.length === 0)
            return 0;
        const failures = this.circuitBreakerWindow.filter(e => e.isFailure).length;
        return failures / this.circuitBreakerWindow.length;
    }
    // --- Helper methods ---
    /**
     * Create a self-arrival event (trigger to generate traffic).
     */
    createSelfArrival(timestamp, context) {
        return {
            id: context.nextId(),
            timestamp,
            targetComponentId: this.id,
            workUnit: {
                id: context.nextId(),
                originClientId: this.id,
                createdAt: timestamp,
                key: '',
                isRead: true,
                retryCount: 0,
                metadata: {},
            },
            kind: EventKind.ARRIVAL,
        };
    }
    /**
     * Create a new WorkUnit originating from this client.
     */
    createWorkUnit(currentTime, context) {
        const numKeys = this.clientConfig.numKeys;
        const key = numKeys && numKeys > 0
            ? `key-${Math.floor(context.random() * numKeys)}`
            : '';
        return {
            id: context.nextId(),
            originClientId: this.id,
            createdAt: currentTime,
            key,
            isRead: true,
            retryCount: 0,
            metadata: {},
        };
    }
    /**
     * Sample from an exponential distribution using the context's seeded PRNG.
     * Returns -mean * ln(1 - U) where U is uniform [0, 1).
     */
    exponentialSample(mean, context) {
        const u = context.random();
        return -mean * Math.log(1 - u);
    }
    /**
     * Compute the current arrival rate for an open-loop pattern with optional ramp-up.
     */
    getOpenLoopRate(currentTime, pattern) {
        const rampUp = pattern.rampUpTime;
        if (!rampUp || rampUp <= 0 || currentTime >= rampUp) {
            return pattern.meanArrivalRate;
        }
        // Use midpoint rate for the next interval to avoid near-zero rates
        // producing enormous inter-arrival times at the start of ramp-up.
        const midpoint = Math.min(currentTime + rampUp / 100, rampUp);
        return (midpoint / rampUp) * pattern.meanArrivalRate;
    }
    /**
     * Compute the current arrival rate for a ramping traffic pattern
     * via linear interpolation between startRate and endRate.
     */
    getRampingRate(currentTime, pattern) {
        if (currentTime >= pattern.duration) {
            return pattern.endRate;
        }
        const fraction = currentTime / pattern.duration;
        return pattern.startRate + (pattern.endRate - pattern.startRate) * fraction;
    }
    /** Return current metrics snapshot */
    getMetrics() {
        return {
            completedCount: this.completedCount,
            failedCount: this.failedCount,
            retriedCount: this.retriedCount,
            timedOutCount: this.timedOutCount,
            inFlightCount: this.inFlightCount,
            tokenBucketTokens: this.tokenBucketTokens,
        };
    }
    /** Reset component to initial state */
    reset() {
        this.inFlightCount = 0;
        this.completedCount = 0;
        this.failedCount = 0;
        this.retriedCount = 0;
        this.timedOutCount = 0;
        this.pendingWorkUnits.clear();
        this.resolvedWorkUnits.clear();
        this.started = false;
        this.circuitBreakerWindow = [];
        if (this.clientConfig.retryStrategy.type === RetryStrategyType.TOKEN_BUCKET) {
            this.tokenBucketTokens = this.clientConfig.retryStrategy.capacity;
        }
        else {
            this.tokenBucketTokens = 0;
        }
    }
}
//# sourceMappingURL=client.js.map