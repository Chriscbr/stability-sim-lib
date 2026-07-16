import { EventKind } from "../../types/events.js";
import { ComponentType } from "../../types/components.js";
import { ThrottleModeType } from "../../types/configs.js";
import { createDepartureToOrigin } from "./shared.js";
/**
 * Throttle component: fast-rejects requests based on admission control.
 *
 * Two modes:
 * - **concurrency**: reject when in-flight count exceeds maxConcurrency
 * - **rps**: reject when EWMA of arrival rate exceeds maxRps
 *
 * Unlike a Queue, the throttle has no buffer — excess arrivals are immediately
 * returned as failures. Place between a load balancer and a server to enforce
 * admission control without queueing delay.
 */
export class Throttle {
    id;
    type = ComponentType.THROTTLE;
    config;
    throttleConfig;
    // Number of items currently in-flight to downstream
    inFlightCount = 0;
    // Track real origin for in-flight items: workUnitId → real originClientId
    pendingOrigins = new Map();
    // EWMA state for RPS mode
    ewmaRate = 0;
    lastArrivalTime = -1;
    // Metrics
    totalAdmitted = 0;
    totalRejected = 0;
    constructor(id, throttleConfig) {
        this.id = id;
        this.throttleConfig = throttleConfig;
        this.config = { type: ComponentType.THROTTLE, ...throttleConfig };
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
    shouldReject(context) {
        const mode = this.throttleConfig.mode;
        switch (mode.type) {
            case ThrottleModeType.DISABLED:
                return false;
            case ThrottleModeType.CONCURRENCY:
                return this.inFlightCount >= mode.maxConcurrency;
            case ThrottleModeType.RPS:
                return this.getEwmaRate(context.currentTime, mode.ewmaHalfLife) > mode.maxRps;
        }
    }
    /**
     * Compute the EWMA arrival rate. On each arrival, we update the estimate
     * using the time since the last arrival as an instantaneous rate sample.
     * The half-life controls how quickly old samples decay.
     */
    getEwmaRate(currentTime, halfLife) {
        if (this.lastArrivalTime < 0)
            return 0;
        const dt = currentTime - this.lastArrivalTime;
        if (dt <= 0)
            return this.ewmaRate;
        // Decay factor: alpha = 1 - 2^(-dt/halfLife)
        const alpha = 1 - Math.pow(2, -dt / halfLife);
        const instantRate = 1 / dt;
        return this.ewmaRate * (1 - alpha) + instantRate * alpha;
    }
    handleArrival(event, context) {
        // Update EWMA before checking (so the current arrival is reflected)
        if (this.throttleConfig.mode.type === ThrottleModeType.RPS) {
            this.ewmaRate = this.getEwmaRate(context.currentTime, this.throttleConfig.mode.ewmaHalfLife);
            this.lastArrivalTime = context.currentTime;
        }
        if (this.shouldReject(context)) {
            this.totalRejected++;
            context.recordMetric(this.id, 'totalRejected', this.totalRejected, context.currentTime);
            context.recordMetric(this.id, 'ewmaRate', this.ewmaRate, context.currentTime);
            return [createDepartureToOrigin(event.workUnit, context, true)];
        }
        const downstreamIds = context.getDownstream(this.id);
        if (downstreamIds.length === 0) {
            return [createDepartureToOrigin(event.workUnit, context, true)];
        }
        this.inFlightCount++;
        this.totalAdmitted++;
        // Stash origin and rewrite so departures route back through the throttle
        this.pendingOrigins.set(event.workUnit.id, event.workUnit.originClientId);
        const arrivalEvent = {
            id: context.nextId(),
            timestamp: context.currentTime,
            targetComponentId: downstreamIds[0],
            workUnit: { ...event.workUnit, originClientId: this.id },
            kind: EventKind.ARRIVAL,
        };
        context.scheduleEvent(arrivalEvent);
        context.recordMetric(this.id, 'inFlight', this.inFlightCount, context.currentTime);
        context.recordMetric(this.id, 'ewmaRate', this.ewmaRate, context.currentTime);
        return [];
    }
    handleDeparture(event, context) {
        this.inFlightCount--;
        const realOrigin = this.pendingOrigins.get(event.workUnit.id);
        this.pendingOrigins.delete(event.workUnit.id);
        context.recordMetric(this.id, 'inFlight', this.inFlightCount, context.currentTime);
        if (!realOrigin)
            return [];
        const failed = event.workUnit.metadata['failed'] === true;
        return [createDepartureToOrigin({ ...event.workUnit, originClientId: realOrigin }, context, failed)];
    }
    getMetrics() {
        return {
            inFlightCount: this.inFlightCount,
            ewmaRate: this.ewmaRate,
            totalAdmitted: this.totalAdmitted,
            totalRejected: this.totalRejected,
        };
    }
    reset() {
        this.inFlightCount = 0;
        this.pendingOrigins.clear();
        this.ewmaRate = 0;
        this.lastArrivalTime = -1;
        this.totalAdmitted = 0;
        this.totalRejected = 0;
    }
}
//# sourceMappingURL=throttle.js.map