import type { Scenario } from './builder/scenario.ts';
import { Scenario as ScenarioBuilder } from './builder/scenario.ts';
import {
  Cache as EngineCache,
  Client as EngineClient,
  Database as EngineDatabase,
  LoadBalancer as EngineLoadBalancer,
  Queue as EngineQueue,
  Server as EngineServer,
  Throttle as EngineThrottle,
} from './engine/index.ts';
import {
  FailureInjector,
  MetricCollector,
  SimulationEngine,
  SimulationStatus,
} from './engine/index.ts';
import { ComponentType } from './types/components.ts';
import type { SimComponent, SimContext } from './types/components.ts';
import type { SimEvent } from './types/events.ts';
import type { MetricSnapshot, TimeSeriesPoint } from './types/metrics.ts';
import type { ComponentJSON, ScenarioJSON } from './types/scenario.ts';

export interface RunOptions {
  /** Simulation seconds between snapshots. Use 0 or null for final-only. */
  snapshotInterval?: number | null;
  /** Trailing simulation-time window used for latency percentiles. */
  latencyWindow?: number;
  /** Safety guard against scenarios that schedule events without advancing. */
  maxEvents?: number;
  /** Invoked for each collected periodic snapshot and the final snapshot. */
  onSnapshot?: (snapshot: MetricSnapshot) => void;
}

export interface SimulationResult {
  status: SimulationStatus;
  simTime: number;
  eventsProcessed: number;
  snapshots: MetricSnapshot[];
  finalSnapshot: MetricSnapshot;
}

export interface SnapshotOptions {
  latencyWindow?: number;
}

/** A synchronous, deterministic execution of one synthesized Scenario. */
export class Simulation {
  readonly #document: ScenarioJSON;
  #components: SimComponent[] = [];
  #componentsById = new Map<string, SimComponent>();
  #engine!: SimulationEngine;
  #failureInjector!: FailureInjector;

  constructor(scenario: Scenario) {
    if (!(scenario instanceof ScenarioBuilder)) {
      throw new TypeError(
        'Simulation expects a Scenario object. Convert low-level input with Scenario.fromJSON().',
      );
    }
    this.#document = scenario.toJSON();
    this.#initialize();
  }

  static fromJSON(input: string | unknown): Simulation {
    return ScenarioBuilder.fromJSON(input).createSimulation();
  }

  get currentTime(): number {
    return this.#engine.currentTime;
  }

  get status(): SimulationStatus {
    return this.#engine.status;
  }

  get queueSize(): number {
    return this.#engine.queueSize;
  }

  /** Advanced access to the extracted discrete-event engine. */
  get engine(): SimulationEngine {
    return this.#engine;
  }

  /** Advanced access to the metric collector. */
  get metrics(): MetricCollector {
    return this.#engine.getMetrics();
  }

  getComponent(id: string): SimComponent | undefined {
    return this.#componentsById.get(id);
  }

  /** Process exactly one queued event. Returns true when complete. */
  step(): boolean {
    return this.#engine.step();
  }

  run(options: RunOptions = {}): SimulationResult {
    const {
      snapshotInterval = 1,
      latencyWindow = 10,
      maxEvents = 10_000_000,
      onSnapshot,
    } = options;
    validateRunOptions({ snapshotInterval, latencyWindow, maxEvents, onSnapshot });

    const snapshots: MetricSnapshot[] = [];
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
          throw new Error(
            `Simulation exceeded maxEvents (${maxEvents}) at t=${this.currentTime}. ` +
            'Check for zero-delay traffic or increase maxEvents.',
          );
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
    } else {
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

  snapshot(options: SnapshotOptions = {}): MetricSnapshot {
    const { latencyWindow = 10 } = options;
    if (!Number.isFinite(latencyWindow) || latencyWindow < 0) {
      throw new RangeError('latencyWindow must be a finite number greater than or equal to 0');
    }

    const componentMetrics: Record<string, Record<string, number>> = {};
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

    const latencyPercentiles = this.metrics.getLatencyPercentiles(
      Math.max(0, this.currentTime - latencyWindow),
      this.currentTime,
    );

    return {
      simTime: this.currentTime,
      componentMetrics,
      latencyPercentiles,
      completedCount,
      failedCount,
    };
  }

  getTimeSeries(componentId: string, metricName: string): TimeSeriesPoint[] {
    return this.metrics
      .getTimeSeries(componentId, metricName)
      .map((point) => ({ ...point }));
  }

  reset(): this {
    this.#initialize();
    return this;
  }

  #initialize(): void {
    this.#components = this.#document.components.map(buildEngineComponent);
    this.#componentsById = new Map(
      this.#components.map((component) => [component.id, component]),
    );

    this.#engine = new SimulationEngine(
      this.#components,
      this.#document.connections,
      {
        schemaVersion: this.#document.schemaVersion,
        name: this.#document.name,
        endTime: this.#document.endTime,
        metricsWindowSize: this.#document.metricsWindowSize,
        seed: this.#document.seed,
        failureScenarios: this.#document.failureScenarios,
      },
    );

    this.#failureInjector = new FailureInjector();
    this.#engine.setFailureInjector(this.#failureInjector);
    this.#failureInjector.scheduleFailures(
      this.#document.failureScenarios,
      (event) => this.#engine.scheduleEvent(event),
      () => this.#engine.nextId(),
    );

    const context = this.#createInitialContext();
    for (const component of this.#components) {
      if (component instanceof EngineClient) {
        for (const event of component.generateInitialEvents(context)) {
          this.#engine.scheduleEvent(event);
        }
      }
    }
  }

  #createInitialContext(): SimContext {
    return {
      currentTime: 0,
      scheduleEvent: (event: SimEvent) => this.#engine.scheduleEvent(event),
      getComponent: (id: string) => {
        const component = this.#componentsById.get(id);
        if (!component) throw new Error(`Component not found: ${id}`);
        return component;
      },
      getDownstream: (componentId: string) => this.#document.connections
        .filter((connection) => connection.sourceId === componentId)
        .map((connection) => connection.targetId),
      random: () => this.#engine.getRng().random(),
      nextId: () => this.#engine.nextId(),
      recordMetric: (componentId: string, name: string, value: number, time: number) => {
        this.metrics.record(componentId, name, value, time);
        if (name === 'latency') this.metrics.recordLatency(value, time);
      },
    };
  }
}

function buildEngineComponent(entry: ComponentJSON): SimComponent {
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

function validateRunOptions(options: Required<Omit<RunOptions, 'onSnapshot'>> & Pick<RunOptions, 'onSnapshot'>): void {
  const { snapshotInterval, latencyWindow, maxEvents, onSnapshot } = options;
  if (
    snapshotInterval !== null &&
    (!Number.isFinite(snapshotInterval) || snapshotInterval < 0)
  ) {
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
