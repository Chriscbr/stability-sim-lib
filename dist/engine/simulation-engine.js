import { EventKind } from "../types/events.js";
import { PriorityQueue } from "./priority-queue.js";
import { MetricCollector } from "./metric-collector.js";
import { SeededRNG } from "./prng.js";
/** Simulation execution status */
export var SimulationStatus;
(function (SimulationStatus) {
    SimulationStatus["IDLE"] = "idle";
    SimulationStatus["RUNNING"] = "running";
    SimulationStatus["PAUSED"] = "paused";
    SimulationStatus["COMPLETED"] = "completed";
})(SimulationStatus || (SimulationStatus = {}));
/**
 * Core discrete-event simulation engine.
 *
 * Processes events in timestamp order from a priority queue, dispatches them
 * to target components, and collects metrics. The simulation clock advances
 * monotonically to each event's timestamp.
 *
 * Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5, 12.1–12.5
 */
export class SimulationEngine {
    /** Event priority queue ordered by (timestamp, insertionOrder) */
    eventQueue;
    /** Registered simulation components keyed by id */
    components;
    /** Downstream connection map: componentId → downstream componentIds[] */
    downstreamMap;
    /** Connection definitions by ID, for network partition lookups */
    connectionById;
    /** Metric collector instance */
    metrics;
    /** Seeded PRNG for deterministic randomness */
    rng;
    /** Current simulation clock (monotonically non-decreasing) */
    _currentTime = 0;
    /** Current engine status */
    _status = SimulationStatus.IDLE;
    /** Speed multiplier (used by the worker for pacing) */
    _speedMultiplier = 1;
    /** Configured simulation end time */
    endTime;
    /** Seed for PRNG (stored for reset) */
    seed;
    /** Flag set by pause() to interrupt the run loop */
    pauseRequested = false;
    /** Monotonic counter for deterministic ID generation */
    _nextIdCounter = 0;
    /** ID of the component currently being dispatched to (for partition checks) */
    currentDispatchId = null;
    /** Initial components for reset */
    initialComponents;
    /** Initial connections for reset */
    initialConnections;
    /** Optional failure injector for handling failure-inject/failure-recover events */
    failureInjector = null;
    constructor(components, connections, config) {
        this.initialComponents = components;
        this.initialConnections = connections;
        this.endTime = config.endTime;
        this.seed = config.seed;
        this.eventQueue = new PriorityQueue();
        this.metrics = new MetricCollector();
        this.rng = new SeededRNG(config.seed);
        // Build component registry
        this.components = new Map();
        for (const comp of components) {
            this.components.set(comp.id, comp);
        }
        // Build downstream connection map and connection-by-ID lookup
        this.downstreamMap = new Map();
        this.connectionById = new Map();
        for (const conn of connections) {
            const existing = this.downstreamMap.get(conn.sourceId);
            if (existing) {
                existing.push(conn.targetId);
            }
            else {
                this.downstreamMap.set(conn.sourceId, [conn.targetId]);
            }
            this.connectionById.set(conn.id, { sourceId: conn.sourceId, targetId: conn.targetId });
        }
    }
    // --- Public accessors ---
    get currentTime() {
        return this._currentTime;
    }
    get status() {
        return this._status;
    }
    get speedMultiplier() {
        return this._speedMultiplier;
    }
    get queueSize() {
        return this.eventQueue.size;
    }
    getMetrics() {
        return this.metrics;
    }
    getRng() {
        return this.rng;
    }
    /** Generate a deterministic unique ID */
    nextId() {
        return 'e' + String(++this._nextIdCounter);
    }
    /** Set the failure injector for handling failure events during simulation */
    setFailureInjector(injector) {
        this.failureInjector = injector;
    }
    // --- Event seeding ---
    /** Insert an initial event into the queue (e.g., first client arrivals, failure injections) */
    scheduleEvent(event) {
        this.eventQueue.insert(event, event.timestamp);
    }
    // --- Control methods (Req 12.1–12.5) ---
    /**
     * Run the simulation continuously until paused, queue empty, or endTime reached.
     * Req 12.1: "play" command runs simulation continuously.
     */
    run() {
        if (this._status === SimulationStatus.COMPLETED)
            return;
        this._status = SimulationStatus.RUNNING;
        this.pauseRequested = false;
        while (!this.pauseRequested) {
            const done = this.processNextEvent();
            if (done)
                break;
        }
        // If we stopped because of pause, set status accordingly
        if (this.pauseRequested && this._status === SimulationStatus.RUNNING) {
            this._status = SimulationStatus.PAUSED;
        }
    }
    /**
     * Pause the simulation, preserving state.
     * Req 12.2: "pause" halts event processing while preserving state.
     */
    pause() {
        this.pauseRequested = true;
        if (this._status === SimulationStatus.RUNNING) {
            this._status = SimulationStatus.PAUSED;
        }
    }
    /**
     * Process exactly one event and then pause.
     * Req 12.3: "step" processes exactly one event.
     */
    step() {
        if (this._status === SimulationStatus.COMPLETED)
            return true;
        this._status = SimulationStatus.RUNNING;
        const done = this.processNextEvent();
        if (!done) {
            this._status = SimulationStatus.PAUSED;
        }
        return done;
    }
    /**
     * Restore the simulation to its initial state.
     * Req 12.5: "reset" restores initial state.
     */
    reset() {
        this._currentTime = 0;
        this._status = SimulationStatus.IDLE;
        this.pauseRequested = false;
        this.eventQueue.clear();
        this.metrics.reset();
        this.rng.seed(this.seed);
        this._nextIdCounter = 0;
        // Reset all components
        for (const comp of this.components.values()) {
            comp.reset();
        }
        // Rebuild component registry from initial components
        this.components.clear();
        for (const comp of this.initialComponents) {
            this.components.set(comp.id, comp);
        }
        // Rebuild downstream map and connection lookup from initial connections
        this.downstreamMap.clear();
        this.connectionById.clear();
        for (const conn of this.initialConnections) {
            const existing = this.downstreamMap.get(conn.sourceId);
            if (existing) {
                existing.push(conn.targetId);
            }
            else {
                this.downstreamMap.set(conn.sourceId, [conn.targetId]);
            }
            this.connectionById.set(conn.id, { sourceId: conn.sourceId, targetId: conn.targetId });
        }
    }
    /**
     * Set the speed multiplier. Actual pacing is done by the worker.
     * Req 12.4: configurable simulation speed multiplier.
     */
    setSpeed(multiplier) {
        this._speedMultiplier = multiplier;
    }
    // --- Core event processing ---
    /**
     * Process the next event from the queue.
     * Returns true if the simulation is done (queue empty or endTime reached).
     *
     * Req 1.1: Events processed in non-decreasing timestamp order (priority queue).
     * Req 1.2: New events from components are inserted into the queue.
     * Req 1.3: Terminates when queue is empty.
     * Req 1.4: Clock is monotonically non-decreasing.
     * Req 1.5: Terminates when endTime is reached.
     */
    processNextEvent() {
        // Req 1.3: empty queue → completed
        if (this.eventQueue.size === 0) {
            this._status = SimulationStatus.COMPLETED;
            return true;
        }
        const event = this.eventQueue.extractMin();
        // Req 1.5: end-time reached → completed
        if (event.timestamp > this.endTime) {
            this._status = SimulationStatus.COMPLETED;
            return true;
        }
        // Req 1.4: advance clock monotonically
        this._currentTime = Math.max(this._currentTime, event.timestamp);
        // Intercept failure-inject and failure-recover events
        if ((event.kind === EventKind.FAILURE_INJECT || event.kind === EventKind.FAILURE_RECOVER) &&
            this.failureInjector) {
            this.failureInjector.handleFailureEvent(event, this.components);
            return false;
        }
        // Look up target component
        const target = this.components.get(event.targetComponentId);
        if (!target) {
            // Target component not found — skip event
            return false;
        }
        // Track dispatching component for network partition checks in scheduleEvent
        this.currentDispatchId = target.id;
        // Create context for this event dispatch
        const context = this.createContext();
        // Dispatch event to target component
        const newEvents = target.handleEvent(event, context);
        // Req 1.2: insert returned events into the queue (checking for partitions)
        for (const newEvent of newEvents) {
            if (!this.isEventBlocked(target.id, newEvent)) {
                this.eventQueue.insert(newEvent, newEvent.timestamp);
            }
        }
        this.currentDispatchId = null;
        return false;
    }
    /**
     * Check whether an event is blocked by a network partition.
     * Only checks events between different components that are connected.
     */
    isEventBlocked(sourceId, event) {
        if (!this.failureInjector)
            return false;
        const targetId = event.targetComponentId;
        if (sourceId === targetId)
            return false;
        return this.failureInjector.isPathBlocked(sourceId, targetId, this.connectionById);
    }
    /** Peek at the next event without removing it (for debugging) */
    peekNextEvent() {
        const event = this.eventQueue.peek();
        if (!event)
            return null;
        return {
            timestamp: event.timestamp,
            kind: event.kind,
            targetComponentId: event.targetComponentId,
            workUnitId: event.workUnit.id,
        };
    }
    /**
     * Create a SimContext for component event handling.
     * Provides currentTime, scheduleEvent, getComponent, getDownstream, random, recordMetric.
     */
    createContext() {
        const engine = this;
        return {
            get currentTime() {
                return engine._currentTime;
            },
            scheduleEvent(event) {
                if (engine.currentDispatchId && engine.isEventBlocked(engine.currentDispatchId, event)) {
                    return; // Dropped by network partition; client timeout handles failure detection
                }
                engine.eventQueue.insert(event, event.timestamp);
            },
            getComponent(id) {
                const comp = engine.components.get(id);
                if (!comp) {
                    throw new Error(`Component not found: ${id}`);
                }
                return comp;
            },
            getDownstream(componentId) {
                return engine.downstreamMap.get(componentId) ?? [];
            },
            random() {
                return engine.rng.random();
            },
            nextId() {
                return engine.nextId();
            },
            recordMetric(componentId, name, value, time) {
                engine.metrics.record(componentId, name, value, time);
                // Also feed latency values into the dedicated latency collector for percentile computation
                if (name === 'latency') {
                    engine.metrics.recordLatency(value, time);
                }
            },
        };
    }
}
//# sourceMappingURL=simulation-engine.js.map