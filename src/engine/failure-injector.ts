import { EventKind } from '../types/events.ts';
import type { SimEvent, WorkUnit } from '../types/events.ts';
import type { SimComponent } from '../types/components.ts';
import { FailureType } from '../types/failures.ts';
import type { FailureScenario } from '../types/failures.ts';
import { Server } from './components/server.ts';
import { Database } from './components/database.ts';
import { Cache } from './components/cache.ts';
import { LoadBalancer } from './components/load-balancer.ts';

/**
 * Failure injector: converts FailureScenarios into timed SimEvents
 * and applies/removes failure effects on components.
 *
 * Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5
 */
export class FailureInjector {
  /** Set of currently disabled connection IDs (for network-partition) */
  private disabledConnections: Set<string> = new Set();

  /**
   * Convert each FailureScenario into a pair of SimEvents (inject + recover)
   * and schedule them via the provided callback.
   *
   * Req 9.1: Failure scenarios trigger at configured simulation time.
   */
  scheduleFailures(
    scenarios: FailureScenario[],
    scheduleEvent: (event: SimEvent) => void,
    nextId: () => string,
  ): void {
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
  handleFailureEvent(
    event: SimEvent,
    components: Map<string, SimComponent>,
  ): void {
    const metadata = event.workUnit.metadata;
    const failureType = metadata.failureType as FailureType;

    if (event.kind === EventKind.FAILURE_INJECT) {
      this.applyFailure(failureType, metadata, components);
    } else if (event.kind === EventKind.FAILURE_RECOVER) {
      this.removeFailure(failureType, metadata, components);
    }
  }

  /**
   * Check whether a connection is currently disabled by a network partition.
   * Req 9.5: network-partition disables a connection.
   */
  isConnectionDisabled(connectionId: string): boolean {
    return this.disabledConnections.has(connectionId);
  }

  /**
   * Check whether traffic between two components is blocked by a network partition.
   * Checks bidirectionally: a partition on connection A→B blocks both A→B and B→A traffic.
   */
  isPathBlocked(
    sourceId: string,
    targetId: string,
    connectionById: Map<string, { sourceId: string; targetId: string }>,
  ): boolean {
    for (const connId of this.disabledConnections) {
      const conn = connectionById.get(connId);
      if (!conn) continue;
      if ((conn.sourceId === sourceId && conn.targetId === targetId) ||
          (conn.sourceId === targetId && conn.targetId === sourceId)) {
        return true;
      }
    }
    return false;
  }

  /** Reset injector state */
  reset(): void {
    this.disabledConnections.clear();
  }

  // --- Private helpers ---

  private createInjectEvent(scenario: FailureScenario, nextId: () => string): SimEvent {
    const workUnit = this.createFailureWorkUnit(scenario, 'inject', nextId);
    return {
      id: nextId(),
      timestamp: scenario.triggerTime,
      targetComponentId: this.getTargetId(scenario),
      workUnit,
      kind: EventKind.FAILURE_INJECT,
    };
  }

  private createRecoverEvent(scenario: FailureScenario, nextId: () => string): SimEvent {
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

  private getTargetId(scenario: FailureScenario): string {
    if (scenario.type === FailureType.NETWORK_PARTITION) {
      return scenario.connectionId;
    }
    return scenario.targetId;
  }

  private getRecoverTime(scenario: FailureScenario): number {
    if (scenario.type === FailureType.SERVER_CRASH) {
      return scenario.recoveryTime;
    }
    if (scenario.type === FailureType.CACHE_FLUSH) {
      return scenario.triggerTime; // unused, but must return something
    }
    return scenario.triggerTime + scenario.duration;
  }

  private createFailureWorkUnit(
    scenario: FailureScenario,
    phase: 'inject' | 'recover',
    nextId: () => string,
  ): WorkUnit {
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

  private extractScenarioDetails(
    scenario: FailureScenario,
  ): Record<string, unknown> {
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

  private applyFailure(
    failureType: FailureType,
    metadata: Record<string, unknown>,
    components: Map<string, SimComponent>,
  ): void {
    switch (failureType) {
      case FailureType.SERVER_CRASH: {
        const comp = components.get(metadata.targetId as string);
        if (comp && comp instanceof Server) {
          comp.setCrashed(true);
        } else if (comp && comp instanceof Database) {
          comp.setCrashed(true);
        }
        break;
      }
      case FailureType.LATENCY_SPIKE: {
        const comp = components.get(metadata.targetId as string);
        if (comp && comp instanceof Server) {
          comp.setLatencySpike(metadata.factor as number);
        } else if (comp && comp instanceof Database) {
          comp.setLatencySpike(metadata.factor as number);
        }
        break;
      }
      case FailureType.CPU_REDUCTION: {
        const server = components.get(metadata.targetId as string);
        if (server && server instanceof Server) {
          server.setCpuReduction(metadata.reductionPercent as number);
        }
        break;
      }
      case FailureType.NETWORK_PARTITION: {
        this.disabledConnections.add(metadata.connectionId as string);
        break;
      }
      case FailureType.CACHE_FLUSH: {
        const comp = components.get(metadata.targetId as string);
        if (comp && comp instanceof Cache) {
          comp.flush();
        }
        break;
      }
      case FailureType.RANDOM_ERROR: {
        const comp = components.get(metadata.targetId as string);
        if (comp && comp instanceof Server) {
          comp.setErrorRate(metadata.errorRate as number);
        } else if (comp && comp instanceof LoadBalancer) {
          comp.setErrorRate(metadata.errorRate as number);
        }
        break;
      }
    }
  }

  private removeFailure(
    failureType: FailureType,
    metadata: Record<string, unknown>,
    components: Map<string, SimComponent>,
  ): void {
    switch (failureType) {
      case FailureType.SERVER_CRASH: {
        const comp = components.get(metadata.targetId as string);
        if (comp && comp instanceof Server) {
          comp.setCrashed(false);
        } else if (comp && comp instanceof Database) {
          comp.setCrashed(false);
        }
        break;
      }
      case FailureType.LATENCY_SPIKE: {
        const comp = components.get(metadata.targetId as string);
        if (comp && comp instanceof Server) {
          comp.setLatencySpike(1);
        } else if (comp && comp instanceof Database) {
          comp.setLatencySpike(1);
        }
        break;
      }
      case FailureType.CPU_REDUCTION: {
        const server = components.get(metadata.targetId as string);
        if (server && server instanceof Server) {
          server.setCpuReduction(0);
        }
        break;
      }
      case FailureType.NETWORK_PARTITION: {
        this.disabledConnections.delete(metadata.connectionId as string);
        break;
      }
      case FailureType.RANDOM_ERROR: {
        const comp = components.get(metadata.targetId as string);
        if (comp && comp instanceof Server) {
          comp.setErrorRate(0);
        } else if (comp && comp instanceof LoadBalancer) {
          comp.setErrorRate(0);
        }
        break;
      }
    }
  }
}
