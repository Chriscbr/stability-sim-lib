import { EventKind } from "../types/events.js";
import { FailureType } from "../types/failures.js";
import { Server } from "./components/server.js";
import { Database } from "./components/database.js";
import { Cache } from "./components/cache.js";
import { LoadBalancer } from "./components/load-balancer.js";
/**
 * Failure injector: converts FailureScenarios into timed SimEvents
 * and applies/removes failure effects on components.
 *
 * Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5
 */
export class FailureInjector {
    /** Set of currently disabled connection IDs (for network-partition) */
    disabledConnections = new Set();
    /**
     * Convert each FailureScenario into a pair of SimEvents (inject + recover)
     * and schedule them via the provided callback.
     *
     * Req 9.1: Failure scenarios trigger at configured simulation time.
     */
    scheduleFailures(scenarios, scheduleEvent, nextId) {
        for (const scenario of scenarios) {
            const injectEvent = this.createInjectEvent(scenario, nextId);
            scheduleEvent(injectEvent);
            // cache-flush is a one-shot event with no recovery
            if (scenario.type !== FailureType.CACHE_FLUSH) {
                const recoverEvent = this.createRecoverEvent(scenario, nextId);
                scheduleEvent(recoverEvent);
            }
        }
    }
    /**
     * Handle a failure-inject or failure-recover event by applying or
     * removing the failure effect on the target component.
     */
    handleFailureEvent(event, components) {
        const metadata = event.workUnit.metadata;
        const failureType = metadata.failureType;
        if (event.kind === EventKind.FAILURE_INJECT) {
            this.applyFailure(failureType, metadata, components);
        }
        else if (event.kind === EventKind.FAILURE_RECOVER) {
            this.removeFailure(failureType, metadata, components);
        }
    }
    /**
     * Check whether a connection is currently disabled by a network partition.
     * Req 9.5: network-partition disables a connection.
     */
    isConnectionDisabled(connectionId) {
        return this.disabledConnections.has(connectionId);
    }
    /**
     * Check whether traffic between two components is blocked by a network partition.
     * Checks bidirectionally: a partition on connection A→B blocks both A→B and B→A traffic.
     */
    isPathBlocked(sourceId, targetId, connectionById) {
        for (const connId of this.disabledConnections) {
            const conn = connectionById.get(connId);
            if (!conn)
                continue;
            if ((conn.sourceId === sourceId && conn.targetId === targetId) ||
                (conn.sourceId === targetId && conn.targetId === sourceId)) {
                return true;
            }
        }
        return false;
    }
    /** Reset injector state */
    reset() {
        this.disabledConnections.clear();
    }
    // --- Private helpers ---
    createInjectEvent(scenario, nextId) {
        const workUnit = this.createFailureWorkUnit(scenario, 'inject', nextId);
        return {
            id: nextId(),
            timestamp: scenario.triggerTime,
            targetComponentId: this.getTargetId(scenario),
            workUnit,
            kind: EventKind.FAILURE_INJECT,
        };
    }
    createRecoverEvent(scenario, nextId) {
        const recoverTime = this.getRecoverTime(scenario);
        const workUnit = this.createFailureWorkUnit(scenario, 'recover', nextId);
        return {
            id: nextId(),
            timestamp: recoverTime,
            targetComponentId: this.getTargetId(scenario),
            workUnit,
            kind: EventKind.FAILURE_RECOVER,
        };
    }
    getTargetId(scenario) {
        if (scenario.type === FailureType.NETWORK_PARTITION) {
            return scenario.connectionId;
        }
        return scenario.targetId;
    }
    getRecoverTime(scenario) {
        if (scenario.type === FailureType.SERVER_CRASH) {
            return scenario.recoveryTime;
        }
        if (scenario.type === FailureType.CACHE_FLUSH) {
            return scenario.triggerTime; // unused, but must return something
        }
        return scenario.triggerTime + scenario.duration;
    }
    createFailureWorkUnit(scenario, phase, nextId) {
        return {
            id: nextId(),
            originClientId: '__failure-injector__',
            createdAt: scenario.triggerTime,
            key: `failure-${scenario.type}`,
            isRead: false,
            retryCount: 0,
            metadata: {
                failureType: scenario.type,
                phase,
                ...this.extractScenarioDetails(scenario),
            },
        };
    }
    extractScenarioDetails(scenario) {
        switch (scenario.type) {
            case FailureType.SERVER_CRASH:
                return { targetId: scenario.targetId, recoveryTime: scenario.recoveryTime };
            case FailureType.LATENCY_SPIKE:
                return { targetId: scenario.targetId, factor: scenario.factor, duration: scenario.duration };
            case FailureType.CPU_REDUCTION:
                return { targetId: scenario.targetId, reductionPercent: scenario.reductionPercent, duration: scenario.duration };
            case FailureType.NETWORK_PARTITION:
                return { connectionId: scenario.connectionId, duration: scenario.duration };
            case FailureType.CACHE_FLUSH:
                return { targetId: scenario.targetId };
            case FailureType.RANDOM_ERROR:
                return { targetId: scenario.targetId, errorRate: scenario.errorRate, duration: scenario.duration };
        }
    }
    applyFailure(failureType, metadata, components) {
        switch (failureType) {
            case FailureType.SERVER_CRASH: {
                const comp = components.get(metadata.targetId);
                if (comp && comp instanceof Server) {
                    comp.setCrashed(true);
                }
                else if (comp && comp instanceof Database) {
                    comp.setCrashed(true);
                }
                break;
            }
            case FailureType.LATENCY_SPIKE: {
                const comp = components.get(metadata.targetId);
                if (comp && comp instanceof Server) {
                    comp.setLatencySpike(metadata.factor);
                }
                else if (comp && comp instanceof Database) {
                    comp.setLatencySpike(metadata.factor);
                }
                break;
            }
            case FailureType.CPU_REDUCTION: {
                const server = components.get(metadata.targetId);
                if (server && server instanceof Server) {
                    server.setCpuReduction(metadata.reductionPercent);
                }
                break;
            }
            case FailureType.NETWORK_PARTITION: {
                this.disabledConnections.add(metadata.connectionId);
                break;
            }
            case FailureType.CACHE_FLUSH: {
                const comp = components.get(metadata.targetId);
                if (comp && comp instanceof Cache) {
                    comp.flush();
                }
                break;
            }
            case FailureType.RANDOM_ERROR: {
                const comp = components.get(metadata.targetId);
                if (comp && comp instanceof Server) {
                    comp.setErrorRate(metadata.errorRate);
                }
                else if (comp && comp instanceof LoadBalancer) {
                    comp.setErrorRate(metadata.errorRate);
                }
                break;
            }
        }
    }
    removeFailure(failureType, metadata, components) {
        switch (failureType) {
            case FailureType.SERVER_CRASH: {
                const comp = components.get(metadata.targetId);
                if (comp && comp instanceof Server) {
                    comp.setCrashed(false);
                }
                else if (comp && comp instanceof Database) {
                    comp.setCrashed(false);
                }
                break;
            }
            case FailureType.LATENCY_SPIKE: {
                const comp = components.get(metadata.targetId);
                if (comp && comp instanceof Server) {
                    comp.setLatencySpike(1);
                }
                else if (comp && comp instanceof Database) {
                    comp.setLatencySpike(1);
                }
                break;
            }
            case FailureType.CPU_REDUCTION: {
                const server = components.get(metadata.targetId);
                if (server && server instanceof Server) {
                    server.setCpuReduction(0);
                }
                break;
            }
            case FailureType.NETWORK_PARTITION: {
                this.disabledConnections.delete(metadata.connectionId);
                break;
            }
            case FailureType.RANDOM_ERROR: {
                const comp = components.get(metadata.targetId);
                if (comp && comp instanceof Server) {
                    comp.setErrorRate(0);
                }
                else if (comp && comp instanceof LoadBalancer) {
                    comp.setErrorRate(0);
                }
                break;
            }
        }
    }
}
//# sourceMappingURL=failure-injector.js.map