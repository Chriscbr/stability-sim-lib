import { Scenario as ScenarioBuilder } from "./builder/scenario.js";
import { Cache as EngineCache, Client as EngineClient, Database as EngineDatabase, LoadBalancer as EngineLoadBalancer, Queue as EngineQueue, Server as EngineServer, Throttle as EngineThrottle, } from "./engine/index.js";
import { FailureInjector, MetricCollector, SimulationEngine, SimulationStatus, } from "./engine/index.js";
import { ComponentType } from "./types/components.js";
/** A synchronous, deterministic execution of one synthesized Scenario. */
export class Simulation {
    #document;
    #components = [];
    #componentsById = new Map();
    #engine;
    #failureInjector;
    constructor(scenario) {
        if (!(scenario instanceof ScenarioBuilder)) {
            throw new TypeError('Simulation expects a Scenario object. Convert low-level input with Scenario.fromJSON().');
        }
        this.#document = scenario.toJSON();
        this.#initialize();
    }
    static fromJSON(input) {
        return ScenarioBuilder.fromJSON(input).createSimulation();
    }
    get currentTime() {
        return this.#engine.currentTime;
    }
    get status() {
        return this.#engine.status;
    }
    get queueSize() {
        return this.#engine.queueSize;
    }
    /** Advanced access to the extracted discrete-event engine. */
    get engine() {
        return this.#engine;
    }
    /** Advanced access to the metric collector. */
    get metrics() {
        return this.#engine.getMetrics();
    }
    getComponent(id) {
        return this.#componentsById.get(id);
    }
    /** Process exactly one queued event. Returns true when complete. */
    step() {
        return this.#engine.step();
    }
    run(options = {}) {
        const { snapshotInterval = 1, latencyWindow = 10, maxEvents = 10_000_000, onSnapshot, } = options;
        validateRunOptions({ snapshotInterval, latencyWindow, maxEvents, onSnapshot });
        const snapshots = [];
        const collectPeriodically = snapshotInterval !== null && snapshotInterval > 0;
        let nextSnapshotAt = collectPeriodically
            ? this.currentTime + snapshotInterval
            : Number.POSITIVE_INFINITY;
        let eventsProcessed = 0;
        let done = this.status === SimulationStatus.COMPLETED;
        while (!done) {
            done = this.#engine.step();
            if (!done) {
                eventsProcessed++;
                if (eventsProcessed > maxEvents) {
                    throw new Error(`Simulation exceeded maxEvents (${maxEvents}) at t=${this.currentTime}. ` +
                        'Check for zero-delay traffic or increase maxEvents.');
                }
            }
            if (!done && collectPeriodically && this.currentTime >= nextSnapshotAt) {
                const current = this.snapshot({ latencyWindow });
                snapshots.push(current);
                onSnapshot?.(current);
                do {
                    nextSnapshotAt += snapshotInterval;
                } while (nextSnapshotAt <= this.currentTime);
            }
        }
        const finalSnapshot = this.snapshot({ latencyWindow });
        if (snapshots.at(-1)?.simTime === finalSnapshot.simTime) {
            snapshots[snapshots.length - 1] = finalSnapshot;
        }
        else {
            snapshots.push(finalSnapshot);
        }
        onSnapshot?.(finalSnapshot);
        return {
            status: this.status,
            simTime: this.currentTime,
            eventsProcessed,
            snapshots,
            finalSnapshot,
        };
    }
    snapshot(options = {}) {
        const { latencyWindow = 10 } = options;
        if (!Number.isFinite(latencyWindow) || latencyWindow < 0) {
            throw new RangeError('latencyWindow must be a finite number greater than or equal to 0');
        }
        const componentMetrics = {};
        let completedCount = 0;
        let failedCount = 0;
        for (const component of this.#components) {
            const metrics = { ...component.getMetrics() };
            componentMetrics[component.id] = metrics;
            if (component.type === ComponentType.CLIENT) {
                completedCount += metrics.completedCount ?? 0;
                failedCount += metrics.failedCount ?? 0;
            }
        }
        const latencyPercentiles = this.metrics.getLatencyPercentiles(Math.max(0, this.currentTime - latencyWindow), this.currentTime);
        return {
            simTime: this.currentTime,
            componentMetrics,
            latencyPercentiles,
            completedCount,
            failedCount,
        };
    }
    getTimeSeries(componentId, metricName) {
        return this.metrics
            .getTimeSeries(componentId, metricName)
            .map((point) => ({ ...point }));
    }
    reset() {
        this.#initialize();
        return this;
    }
    #initialize() {
        this.#components = this.#document.components.map(buildEngineComponent);
        this.#componentsById = new Map(this.#components.map((component) => [component.id, component]));
        this.#engine = new SimulationEngine(this.#components, this.#document.connections, {
            schemaVersion: this.#document.schemaVersion,
            name: this.#document.name,
            endTime: this.#document.endTime,
            metricsWindowSize: this.#document.metricsWindowSize,
            seed: this.#document.seed,
            failureScenarios: this.#document.failureScenarios,
        });
        this.#failureInjector = new FailureInjector();
        this.#engine.setFailureInjector(this.#failureInjector);
        this.#failureInjector.scheduleFailures(this.#document.failureScenarios, (event) => this.#engine.scheduleEvent(event), () => this.#engine.nextId());
        const context = this.#createInitialContext();
        for (const component of this.#components) {
            if (component instanceof EngineClient) {
                for (const event of component.generateInitialEvents(context)) {
                    this.#engine.scheduleEvent(event);
                }
            }
        }
    }
    #createInitialContext() {
        return {
            currentTime: 0,
            scheduleEvent: (event) => this.#engine.scheduleEvent(event),
            getComponent: (id) => {
                const component = this.#componentsById.get(id);
                if (!component)
                    throw new Error(`Component not found: ${id}`);
                return component;
            },
            getDownstream: (componentId) => this.#document.connections
                .filter((connection) => connection.sourceId === componentId)
                .map((connection) => connection.targetId),
            random: () => this.#engine.getRng().random(),
            nextId: () => this.#engine.nextId(),
            recordMetric: (componentId, name, value, time) => {
                this.metrics.record(componentId, name, value, time);
                if (name === 'latency')
                    this.metrics.recordLatency(value, time);
            },
        };
    }
}
function buildEngineComponent(entry) {
    switch (entry.type) {
        case ComponentType.CLIENT:
            return new EngineClient(entry.id, entry.config);
        case ComponentType.SERVER:
            return new EngineServer(entry.id, entry.config);
        case ComponentType.DATABASE:
            return new EngineDatabase(entry.id, entry.config);
        case ComponentType.CACHE:
            return new EngineCache(entry.id, entry.config);
        case ComponentType.LOAD_BALANCER:
            return new EngineLoadBalancer(entry.id, entry.config);
        case ComponentType.QUEUE:
            return new EngineQueue(entry.id, entry.config);
        case ComponentType.THROTTLE:
            return new EngineThrottle(entry.id, entry.config);
    }
}
function validateRunOptions(options) {
    const { snapshotInterval, latencyWindow, maxEvents, onSnapshot } = options;
    if (snapshotInterval !== null &&
        (!Number.isFinite(snapshotInterval) || snapshotInterval < 0)) {
        throw new RangeError('snapshotInterval must be null or a finite number greater than or equal to 0');
    }
    if (!Number.isFinite(latencyWindow) || latencyWindow < 0) {
        throw new RangeError('latencyWindow must be a finite number greater than or equal to 0');
    }
    if (!Number.isInteger(maxEvents) || maxEvents < 1) {
        throw new RangeError('maxEvents must be a positive integer');
    }
    if (onSnapshot !== undefined && typeof onSnapshot !== 'function') {
        throw new TypeError('onSnapshot must be a function');
    }
}
//# sourceMappingURL=simulation.js.map