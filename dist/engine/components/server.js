import { EventKind } from "../../types/events.js";
import { ComponentType } from "../../types/components.js";
import { createDepartureToOrigin, sampleDistribution, applyLoadDependentLatency } from "./shared.js";
/**
 * Server component: processes work units with configurable service time,
 * concurrency limits, load-dependent latency, and failure state handling.
 *
 * Has no internal queue — rejects arrivals when all concurrency slots are full.
 * Use an explicit Queue component upstream for buffering.
 */
export class Server {
    id;
    type = ComponentType.SERVER;
    config;
    serverConfig;
    // Concurrency tracking
    activeCount = 0;
    // Failure states
    crashed = false;
    latencySpikeMultiplier = 1;
    cpuReductionPercent = 0;
    errorRate = 0;
    // Metrics
    tpsProcessed = 0;
    totalRejected = 0;
    constructor(id, serverConfig) {
        this.id = id;
        this.serverConfig = serverConfig;
        this.config = { type: ComponentType.SERVER, ...serverConfig };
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
        // Random error injection: fail a percentage of requests
        if (this.errorRate > 0 && context.random() < this.errorRate) {
            this.totalRejected++;
            return [createDepartureToOrigin(event.workUnit, context, true)];
        }
        const effectiveLimit = this.getEffectiveConcurrencyLimit();
        if (this.activeCount >= effectiveLimit) {
            this.totalRejected++;
            return [createDepartureToOrigin(event.workUnit, context, true)];
        }
        return this.startProcessing(event.workUnit, context);
    }
    handleDeparture(event, context) {
        this.activeCount--;
        this.tpsProcessed++;
        this.recordUtilization(context);
        return [createDepartureToOrigin(event.workUnit, context, false)];
    }
    startProcessing(workUnit, context) {
        this.activeCount++;
        this.recordUtilization(context);
        const serviceTime = this.computeServiceTime(context);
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
    computeServiceTime(context) {
        let base = sampleDistribution(this.serverConfig.serviceTimeDistribution, context);
        if (this.serverConfig.loadDependentLatency) {
            base = applyLoadDependentLatency(base, this.getUtilization(), this.serverConfig.loadDependentLatency);
        }
        base *= this.latencySpikeMultiplier;
        return base;
    }
    getEffectiveConcurrencyLimit() {
        const base = this.serverConfig.concurrencyLimit;
        if (this.cpuReductionPercent > 0) {
            return Math.max(1, Math.floor(base * (1 - this.cpuReductionPercent / 100)));
        }
        return base;
    }
    getUtilization() {
        const effectiveLimit = this.getEffectiveConcurrencyLimit();
        if (effectiveLimit === 0)
            return 1;
        return this.activeCount / effectiveLimit;
    }
    recordUtilization(context) {
        context.recordMetric(this.id, 'utilization', this.getUtilization(), context.currentTime);
    }
    setCrashed(crashed) { this.crashed = crashed; }
    setLatencySpike(multiplier) { this.latencySpikeMultiplier = multiplier; }
    setCpuReduction(reductionPercent) { this.cpuReductionPercent = reductionPercent; }
    setErrorRate(rate) { this.errorRate = rate; }
    getMetrics() {
        return {
            activeCount: this.activeCount,
            utilization: this.getUtilization(),
            tpsProcessed: this.tpsProcessed,
            totalRejected: this.totalRejected,
            crashed: this.crashed ? 1 : 0,
            latencySpikeMultiplier: this.latencySpikeMultiplier,
            cpuReductionPercent: this.cpuReductionPercent,
            errorRate: this.errorRate,
        };
    }
    reset() {
        this.activeCount = 0;
        this.crashed = false;
        this.latencySpikeMultiplier = 1;
        this.cpuReductionPercent = 0;
        this.errorRate = 0;
        this.tpsProcessed = 0;
        this.totalRejected = 0;
    }
}
//# sourceMappingURL=server.js.map