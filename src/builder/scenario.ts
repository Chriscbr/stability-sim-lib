import { Simulation } from '../simulation.ts';
import { ComponentType } from '../types/components.ts';
import type { ComponentConfig } from '../types/components.ts';
import { FailureType } from '../types/failures.ts';
import type { ComponentJSON, ScenarioJSON } from '../types/scenario.ts';
import type { RunOptions, SimulationResult } from '../simulation.ts';
import {
  Cache,
  Client,
  Component,
  Database,
  LoadBalancer,
  Queue,
  Server,
  Throttle,
  connectDeclaredComponents,
  getDeclaredConnections,
  isConnectableComponent,
  isTargetComponent,
} from './components.ts';
import type {
  AnyComponent,
} from './components.ts';
import { Connection } from './connection.ts';
import {
  CacheFlush,
  CpuReduction,
  LatencySpike,
  NetworkPartition,
  RandomError,
  ServerCrash,
} from './failures.ts';
import type { AnyFailure } from './failures.ts';
import {
  ScenarioValidationError,
  ValidationIssueCode,
  parseScenarioJSON,
} from './validation.ts';
import type { ValidationIssue } from './validation.ts';

export interface ScenarioOptions {
  name: string;
  seed?: number;
  endTime?: number;
  metricsWindowSize?: number;
}

/**
 * Typed builder for a complete simulation scenario.
 *
 * Component and failure objects retain identity, so normal builder code never
 * needs to pass component or connection IDs around.
 */
export class Scenario {
  readonly name: string;
  readonly seed: number;
  readonly endTime: number;
  readonly metricsWindowSize: number;

  readonly #components: AnyComponent[] = [];
  readonly #failures: AnyFailure[] = [];

  constructor(options: ScenarioOptions) {
    if (!options || typeof options !== 'object') {
      throw new TypeError('Scenario options are required');
    }
    if (typeof options.name !== 'string' || options.name.trim().length === 0) {
      throw new TypeError('Scenario name must be a non-empty string');
    }
    this.name = options.name;
    this.seed = assertFinite(options.seed ?? 42, 'seed');
    this.endTime = assertNonNegative(options.endTime ?? 60, 'endTime');
    this.metricsWindowSize = assertPositive(
      options.metricsWindowSize ?? 1,
      'metricsWindowSize',
    );
  }

  get components(): readonly AnyComponent[] {
    return [...this.#components];
  }

  get connections(): readonly Connection[] {
    return this.#components.flatMap((component) => getDeclaredConnections(component));
  }

  get failures(): readonly AnyFailure[] {
    return [...this.#failures];
  }

  /** Add a component and return that same typed object for convenient assignment. */
  add<T extends AnyComponent>(component: T): T {
    if (!(component instanceof Component)) {
      throw new TypeError('scenario.add() expects a component object');
    }
    const existing = this.#components.find((candidate) => candidate.id === component.id);
    if (existing) {
      if (existing === component) return component;
      throw new Error(`A component with id "${component.id}" already exists`);
    }
    this.#components.push(component);
    return component;
  }

  /** Add several components in one fluent call. */
  addAll(...components: AnyComponent[]): this {
    for (const component of components) this.add(component);
    return this;
  }

  /** Add a typed failure object and return it. */
  addFailure<T extends AnyFailure>(failure: T): T {
    this.#assertFailureReferences(failure);
    if (this.#failures.includes(failure)) return failure;
    this.#failures.push(failure);
    return failure;
  }

  /** Return all semantic validation issues without throwing. */
  validate(): readonly ValidationIssue[] {
    const topologyIssues = this.#collectTopologyIssues();
    if (topologyIssues.length > 0) return topologyIssues;
    try {
      parseScenarioJSON(this.#buildDocument());
      return [];
    } catch (error) {
      if (error instanceof ScenarioValidationError) return error.issues;
      throw error;
    }
  }

  /** Throw ScenarioValidationError unless the scenario is ready to run. */
  assertValid(): void {
    const issues = this.validate();
    if (issues.length > 0) throw new ScenarioValidationError(issues);
  }

  /** Emit the explicit, ID-based document accepted by Scenario.fromJSON(). */
  toJSON(): ScenarioJSON {
    const topologyIssues = this.#collectTopologyIssues();
    if (topologyIssues.length > 0) throw new ScenarioValidationError(topologyIssues);
    return parseScenarioJSON(this.#buildDocument());
  }

  createSimulation(): Simulation {
    return new Simulation(this);
  }

  run(options?: RunOptions): SimulationResult {
    return this.createSimulation().run(options);
  }

  /** Build a typed Scenario from explicit, low-level JSON or a saved app document. */
  static fromJSON(input: string | unknown): Scenario {
    return Scenario.#fromDocument(parseScenarioJSON(input));
  }

  static #fromDocument(document: ScenarioJSON): Scenario {
    const scenario = new Scenario({
      name: document.name,
      seed: document.seed,
      endTime: document.endTime,
      metricsWindowSize: document.metricsWindowSize,
    });
    const componentById = new Map<string, AnyComponent>();

    for (const entry of document.components) {
      const component = componentFromJSON(entry);
      scenario.add(component);
      componentById.set(component.id, component);
    }

    const connectionById = new Map<string, Connection>();
    for (const entry of document.connections) {
      const source = componentById.get(entry.sourceId);
      const target = componentById.get(entry.targetId);
      if (!source || !target || !isConnectableComponent(source) || !isTargetComponent(target)) {
        throw new Error('Validated scenario contained an invalid connection');
      }
      const connection = connectDeclaredComponents(source, target, { id: entry.id });
      connectionById.set(connection.id, connection);
    }

    for (const entry of document.failureScenarios) {
      scenario.addFailure(failureFromJSON(entry, componentById, connectionById));
    }

    scenario.assertValid();
    return scenario;
  }

  #buildDocument(): ScenarioJSON {
    const components = this.#components.map((component): ComponentJSON => {
      const downstreamId = this.connections.find((link) => link.source === component)?.target.id;
      const config = component.toConfig(downstreamId);
      return componentJSON(component.id, config);
    });

    return {
      schemaVersion: 1,
      name: this.name,
      seed: this.seed,
      endTime: this.endTime,
      metricsWindowSize: this.metricsWindowSize,
      components,
      connections: this.connections.map((connection) => ({
        id: connection.id,
        sourceId: connection.source.id,
        targetId: connection.target.id,
      })),
      failureScenarios: this.#failures.map((failure) => failure.toJSON()),
    };
  }

  #collectTopologyIssues(): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    for (const [index, component] of this.#components.entries()) {
      const outgoing = this.connections.filter((connection) => connection.source === component);
      if (component.type === ComponentType.LOAD_BALANCER && outgoing.length < 1) {
        issues.push({
          code: ValidationIssueCode.INVALID_TOPOLOGY,
          path: `$.components[${index}]`,
          message: 'Load balancer requires at least one downstream connection',
        });
      }
      if (
        (component.type === ComponentType.CLIENT ||
          component.type === ComponentType.CACHE ||
          component.type === ComponentType.QUEUE ||
          component.type === ComponentType.THROTTLE) &&
        outgoing.length !== 1
      ) {
        issues.push({
          code: ValidationIssueCode.INVALID_TOPOLOGY,
          path: `$.components[${index}]`,
          message: `${component.type} requires exactly one downstream connection`,
        });
      }
    }
    return issues;
  }

  #assertFailureReferences(failure: AnyFailure): void {
    if (failure instanceof NetworkPartition) {
      if (!this.connections.includes(failure.connection)) {
        throw new Error(`Network partition connection "${failure.connection.id}" is not in this scenario`);
      }
      return;
    }
    if (!this.#components.includes(failure.target)) {
      throw new Error(`Failure target "${failure.target.id}" is not in this scenario`);
    }
  }

}

function componentJSON(id: string, config: ComponentConfig): ComponentJSON {
  const { type, ...props } = config;
  return { id, type, config: props } as ComponentJSON;
}

function componentFromJSON(entry: ComponentJSON): AnyComponent {
  switch (entry.type) {
    case ComponentType.CLIENT: {
      const { targetComponentId: _target, ...props } = entry.config;
      return new Client(entry.id, props);
    }
    case ComponentType.SERVER:
      return new Server(entry.id, entry.config);
    case ComponentType.DATABASE:
      return new Database(entry.id, entry.config);
    case ComponentType.CACHE: {
      const { downstreamComponentId: _target, ...props } = entry.config;
      return new Cache(entry.id, props);
    }
    case ComponentType.LOAD_BALANCER:
      return new LoadBalancer(entry.id, entry.config);
    case ComponentType.QUEUE:
      return new Queue(entry.id, entry.config);
    case ComponentType.THROTTLE:
      return new Throttle(entry.id, entry.config);
  }
}

function failureFromJSON(
  entry: ScenarioJSON['failureScenarios'][number],
  components: ReadonlyMap<string, AnyComponent>,
  connections: ReadonlyMap<string, Connection>,
): AnyFailure {
  switch (entry.type) {
    case FailureType.SERVER_CRASH: {
      const target = components.get(entry.targetId);
      if (!(target instanceof Server || target instanceof Database)) throw new Error('Invalid server-crash target');
      return new ServerCrash(target, entry);
    }
    case FailureType.LATENCY_SPIKE: {
      const target = components.get(entry.targetId);
      if (!(target instanceof Server || target instanceof Database)) throw new Error('Invalid latency-spike target');
      return new LatencySpike(target, entry);
    }
    case FailureType.CPU_REDUCTION: {
      const target = components.get(entry.targetId);
      if (!(target instanceof Server)) throw new Error('Invalid cpu-reduction target');
      return new CpuReduction(target, entry);
    }
    case FailureType.NETWORK_PARTITION: {
      const connection = connections.get(entry.connectionId);
      if (!connection) throw new Error('Invalid network-partition connection');
      return new NetworkPartition(connection, entry);
    }
    case FailureType.CACHE_FLUSH: {
      const target = components.get(entry.targetId);
      if (!(target instanceof Cache)) throw new Error('Invalid cache-flush target');
      return new CacheFlush(target, entry);
    }
    case FailureType.RANDOM_ERROR: {
      const target = components.get(entry.targetId);
      if (!(target instanceof Server || target instanceof LoadBalancer)) throw new Error('Invalid random-error target');
      return new RandomError(target, entry);
    }
  }
}

function assertFinite(value: number, name: string): number {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be a finite number`);
  return value;
}

function assertNonNegative(value: number, name: string): number {
  assertFinite(value, name);
  if (value < 0) throw new RangeError(`${name} must be greater than or equal to 0`);
  return value;
}

function assertPositive(value: number, name: string): number {
  assertFinite(value, name);
  if (value <= 0) throw new RangeError(`${name} must be greater than 0`);
  return value;
}
