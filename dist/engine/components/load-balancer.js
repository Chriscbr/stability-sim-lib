import { EventKind } from "../../types/events.js";
import { ComponentType } from "../../types/components.js";
import { LoadBalancerStrategy } from "../../types/configs.js";
import { createDepartureToOrigin } from "./shared.js";
/**
 * LoadBalancer component: distributes incoming work units across downstream
 * components using a configurable strategy (round-robin, random, least-connections).
 *
 * Validates: Requirements 8.1, 8.2, 8.3
 */
export class LoadBalancer {
    id;
    type = ComponentType.LOAD_BALANCER;
    config;
    lbConfig;
    // Round-robin index
    rrIndex = 0;
    // Least-connections tracking: downstream ID → active connection count
    connectionCounts = new Map();
    // Failure states
    failedDownstream = new Set();
    errorRate = 0;
    // Track in-flight work units to know which downstream they went to
    workUnitToDownstream = new Map();
    // Track real origin for in-flight items: workUnitId → real originClientId
    pendingOrigins = new Map();
    // Metrics
    totalForwarded = 0;
    totalFailed = 0;
    constructor(id, lbConfig) {
        this.id = id;
        this.lbConfig = lbConfig;
        this.config = { type: ComponentType.LOAD_BALANCER, ...lbConfig };
    }
    /**
     * Process an incoming event.
     *
     * 'arrival': Select a downstream component based on strategy, forward the work unit.
     * 'departure': Forward response back to origin, decrement connection count.
     */
    handleEvent(event, context) {
        if (event.kind === EventKind.ARRIVAL) {
            return this.handleArrival(event, context);
        }
        else if (event.kind === EventKind.DEPARTURE) {
            return this.handleDeparture(event, context);
        }
        return [];
    }
    /**
     * Handle an arrival: select a downstream and forward the work unit.
     * Excludes failed downstream components (Req 8.2).
     * Returns failure if all downstream are failed (Req 8.3).
     */
    handleArrival(event, context) {
        // Random error injection
        if (this.errorRate > 0 && context.random() < this.errorRate) {
            this.totalFailed++;
            return [createDepartureToOrigin(event.workUnit, context, true)];
        }
        const allDownstream = context.getDownstream(this.id);
        const available = allDownstream.filter(id => !this.failedDownstream.has(id));
        // All downstream failed → return failure to origin (Req 8.3)
        if (available.length === 0) {
            this.totalFailed++;
            return [createDepartureToOrigin(event.workUnit, context, true)];
        }
        const selected = this.selectDownstream(available, context);
        // Track for least-connections decrement on departure
        this.workUnitToDownstream.set(event.workUnit.id, selected);
        const count = this.connectionCounts.get(selected) ?? 0;
        this.connectionCounts.set(selected, count + 1);
        this.totalForwarded++;
        // Stash real origin and rewrite so departures route back through this LB
        this.pendingOrigins.set(event.workUnit.id, event.workUnit.originClientId);
        // Forward as arrival to selected downstream
        const arrivalEvent = {
            id: context.nextId(),
            timestamp: context.currentTime,
            targetComponentId: selected,
            workUnit: { ...event.workUnit, originClientId: this.id },
            kind: EventKind.ARRIVAL,
        };
        context.scheduleEvent(arrivalEvent);
        return [];
    }
    /**
     * Handle a departure from downstream: forward response back to origin,
     * decrement connection count for least-connections tracking.
     */
    handleDeparture(event, context) {
        const downstreamId = this.workUnitToDownstream.get(event.workUnit.id);
        if (downstreamId) {
            const count = this.connectionCounts.get(downstreamId) ?? 0;
            this.connectionCounts.set(downstreamId, Math.max(0, count - 1));
            this.workUnitToDownstream.delete(event.workUnit.id);
        }
        // Restore real origin; drop stale duplicates (same pattern as Queue)
        const realOrigin = this.pendingOrigins.get(event.workUnit.id);
        this.pendingOrigins.delete(event.workUnit.id);
        if (!realOrigin)
            return [];
        const failed = event.workUnit.metadata['failed'] === true;
        return [createDepartureToOrigin({ ...event.workUnit, originClientId: realOrigin }, context, failed)];
    }
    /**
     * Select a downstream component based on the configured strategy (Req 8.1).
     */
    selectDownstream(available, context) {
        switch (this.lbConfig.strategy) {
            case LoadBalancerStrategy.ROUND_ROBIN:
                return this.selectRoundRobin(available);
            case LoadBalancerStrategy.RANDOM:
                return this.selectRandom(available, context);
            case LoadBalancerStrategy.LEAST_CONNECTIONS:
                return this.selectLeastConnections(available);
        }
    }
    /** Round-robin: cycle through available downstream in order */
    selectRoundRobin(available) {
        const index = this.rrIndex % available.length;
        this.rrIndex++;
        return available[index];
    }
    /** Random: use context.random() to pick a random downstream */
    selectRandom(available, context) {
        const index = Math.floor(context.random() * available.length);
        return available[index];
    }
    /** Least-connections: pick the downstream with the fewest active connections */
    selectLeastConnections(available) {
        let minCount = Infinity;
        let selected = available[0];
        for (const id of available) {
            const count = this.connectionCounts.get(id) ?? 0;
            if (count < minCount) {
                minCount = count;
                selected = id;
            }
        }
        return selected;
    }
    // --- Failure state setters (called by failure injector) ---
    setErrorRate(rate) { this.errorRate = rate; }
    /** Mark a downstream component as failed (Req 8.2) */
    setDownstreamFailed(componentId, failed) {
        if (failed) {
            this.failedDownstream.add(componentId);
        }
        else {
            this.failedDownstream.delete(componentId);
        }
    }
    /** Return current metrics snapshot */
    getMetrics() {
        return {
            tpsForwarded: this.totalForwarded,
            totalFailed: this.totalFailed,
            failedDownstreamCount: this.failedDownstream.size,
            errorRate: this.errorRate,
        };
    }
    /** Reset component to initial state */
    reset() {
        this.rrIndex = 0;
        this.connectionCounts.clear();
        this.failedDownstream.clear();
        this.errorRate = 0;
        this.workUnitToDownstream.clear();
        this.pendingOrigins.clear();
        this.totalForwarded = 0;
        this.totalFailed = 0;
    }
}
//# sourceMappingURL=load-balancer.js.map