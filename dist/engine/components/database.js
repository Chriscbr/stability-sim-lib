import { EventKind } from "../../types/events.js";
import { ComponentType } from "../../types/components.js";
import { createDepartureToOrigin, sampleDistribution, applyLoadDependentLatency } from "./shared.js";
/**
 * Database component: processes work units with separate read/write latency
 * distributions, connection pool limits, and load-dependent latency scaling.
 */
export class Database {
    id;
    type = ComponentType.DATABASE;
    config;
    dbConfig;
    // Connection pool tracking
    activeConnections = 0;
    waitQueue = [];
    // Failure states
    crashed = false;
    latencySpikeMultiplier = 1;
    // Metrics
    totalProcessed = 0;
    totalRejected = 0;
    constructor(id, dbConfig) {
        this.id = id;
        this.dbConfig = dbConfig;
        this.config = { type: ComponentType.DATABASE, ...dbConfig };
    }
    handleEvent(event, context) {
        if (event.kind === EventKind.ARRIVAL) {
            return this.handleArrival(event, context);
        }
        else if (event.kind === EventKind.DEPARTURE) {
            return this.handleDeparture(event, context);
        }
        return [];
    }
    handleArrival(event, context) {
        if (this.crashed) {
            this.totalRejected++;
            return [createDepartureToOrigin(event.workUnit, context, true)];
        }
        if (this.activeConnections >= this.dbConfig.connectionPoolSize) {
            this.waitQueue.push(event);
            return [];
        }
        return this.startProcessing(event.workUnit, context);
    }
    handleDeparture(event, context) {
        const events = [];
        this.activeConnections--;
        this.totalProcessed++;
        this.recordUtilization(context);
        events.push(createDepartureToOrigin(event.workUnit, context, false));
        if (this.waitQueue.length > 0 && this.activeConnections < this.dbConfig.connectionPoolSize) {
            const next = this.waitQueue.shift();
            events.push(...this.startProcessing(next.workUnit, context));
        }
        return events;
    }
    startProcessing(workUnit, context) {
        this.activeConnections++;
        this.recordUtilization(context);
        const serviceTime = this.computeServiceTime(workUnit, context);
        const departureEvent = {
            id: context.nextId(),
            timestamp: context.currentTime + serviceTime,
            targetComponentId: this.id,
            workUnit,
            kind: EventKind.DEPARTURE,
        };
        context.scheduleEvent(departureEvent);
        return [];
    }
    computeServiceTime(workUnit, context) {
        const dist = workUnit.isRead
            ? this.dbConfig.readLatencyDistribution
            : this.dbConfig.writeLatencyDistribution;
        let base = sampleDistribution(dist, context);
        if (this.dbConfig.loadDependentLatency) {
            base = applyLoadDependentLatency(base, this.getUtilization(), this.dbConfig.loadDependentLatency);
        }
        base *= this.latencySpikeMultiplier;
        return base;
    }
    getUtilization() {
        if (this.dbConfig.connectionPoolSize === 0)
            return 1;
        return this.activeConnections / this.dbConfig.connectionPoolSize;
    }
    recordUtilization(context) {
        context.recordMetric(this.id, 'utilization', this.getUtilization(), context.currentTime);
    }
    setCrashed(crashed) { this.crashed = crashed; }
    setLatencySpike(multiplier) { this.latencySpikeMultiplier = multiplier; }
    getMetrics() {
        return {
            activeConnections: this.activeConnections,
            queueDepth: this.waitQueue.length,
            utilization: this.getUtilization(),
            totalProcessed: this.totalProcessed,
            totalRejected: this.totalRejected,
            crashed: this.crashed ? 1 : 0,
            latencySpikeMultiplier: this.latencySpikeMultiplier,
        };
    }
    reset() {
        this.activeConnections = 0;
        this.waitQueue = [];
        this.crashed = false;
        this.latencySpikeMultiplier = 1;
        this.totalProcessed = 0;
        this.totalRejected = 0;
    }
}
//# sourceMappingURL=database.js.map