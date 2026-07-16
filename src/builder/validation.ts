import { ComponentType } from '../types/components.ts';
import {
  CacheEvictionPolicy,
  DistributionType,
  LoadBalancerStrategy,
  LoadDependentLatencyMode,
  QueueOrdering,
  RetryStrategyType,
  ThrottleModeType,
  TrafficPatternType,
} from '../types/configs.ts';
import { FailureType } from '../types/failures.ts';
import type { FailureScenario } from '../types/failures.ts';
import type { ScenarioJSON } from '../types/scenario.ts';

export enum ValidationIssueCode {
  INVALID_JSON = 'invalid-json',
  INVALID_TYPE = 'invalid-type',
  MISSING_FIELD = 'missing-field',
  OUT_OF_RANGE = 'out-of-range',
  UNSUPPORTED_VALUE = 'unsupported-value',
  DUPLICATE_ID = 'duplicate-id',
  UNKNOWN_REFERENCE = 'unknown-reference',
  INVALID_TOPOLOGY = 'invalid-topology',
  CONFLICTING_VALUE = 'conflicting-value',
}

export interface ValidationIssue {
  code: ValidationIssueCode;
  path: string;
  message: string;
}

export class ScenarioValidationError extends Error {
  readonly issues: readonly ValidationIssue[];

  constructor(issues: readonly ValidationIssue[]) {
    const details = issues
      .slice(0, 5)
      .map((issue) => `${issue.path}: ${issue.message}`)
      .join('; ');
    const suffix = issues.length > 5 ? `; and ${issues.length - 5} more` : '';
    super(`Invalid simulation scenario: ${details}${suffix}`);
    this.name = 'ScenarioValidationError';
    this.issues = issues;
  }
}

const COMPONENT_TYPES = [
  ComponentType.CLIENT,
  ComponentType.SERVER,
  ComponentType.DATABASE,
  ComponentType.CACHE,
  ComponentType.LOAD_BALANCER,
  ComponentType.QUEUE,
  ComponentType.THROTTLE,
] as const satisfies readonly ComponentType[];

const FAILURE_TYPES = [
  FailureType.SERVER_CRASH,
  FailureType.LATENCY_SPIKE,
  FailureType.CPU_REDUCTION,
  FailureType.NETWORK_PARTITION,
  FailureType.CACHE_FLUSH,
  FailureType.RANDOM_ERROR,
] as const satisfies readonly FailureScenario['type'][];

type UnknownRecord = Record<string, unknown>;

/** Parse and validate either canonical low-level JSON or a stability-sim save document. */
export function parseScenarioJSON(input: string | unknown): ScenarioJSON {
  let parsed: unknown = input;
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(input) as unknown;
    } catch (error) {
      throw new ScenarioValidationError([{
        code: ValidationIssueCode.INVALID_JSON,
        path: '$',
        message: error instanceof Error ? error.message : 'Invalid JSON string',
      }]);
    }
  }

  const issues: ValidationIssue[] = [];
  const root = expectRecord(parsed, '$', issues);
  if (!root) throw new ScenarioValidationError(issues);

  const normalizedRoot = normalizeSavedDocument(root, issues);
  const name = readString(normalizedRoot, 'name', '$.name', issues);
  const seed = readNumber(normalizedRoot, 'seed', '$.seed', issues);
  const endTime = readNumber(normalizedRoot, 'endTime', '$.endTime', issues, { min: 0 });
  const metricsWindowSize = normalizedRoot.metricsWindowSize === undefined
    ? 1
    : readNumber(normalizedRoot, 'metricsWindowSize', '$.metricsWindowSize', issues, { minExclusive: 0 });

  if (normalizedRoot.schemaVersion !== undefined) {
    const version = readNumber(normalizedRoot, 'schemaVersion', '$.schemaVersion', issues, { integer: true });
    if (version !== undefined && version !== 1) {
      addIssue(issues, 'unsupported-value', '$.schemaVersion', 'Only schemaVersion 1 is supported');
    }
  }

  const components = parseComponents(normalizedRoot.components, issues);
  const connections = parseConnections(normalizedRoot.connections, issues);
  const failureScenarios = parseFailures(normalizedRoot.failureScenarios, issues);

  const document: ScenarioJSON = {
    schemaVersion: 1,
    name: name ?? '',
    seed: seed ?? 0,
    endTime: endTime ?? 0,
    metricsWindowSize: metricsWindowSize ?? 1,
    components,
    connections,
    failureScenarios,
  };

  validateReferencesAndTopology(document, issues);

  if (issues.length > 0) throw new ScenarioValidationError(issues);
  return clone(document);
}

function normalizeSavedDocument(root: UnknownRecord, issues: ValidationIssue[]): UnknownRecord {
  if (root.architecture === undefined && root.simulationConfig === undefined) return root;

  const architecture = expectRecord(root.architecture, '$.architecture', issues);
  const config = expectRecord(root.simulationConfig, '$.simulationConfig', issues);
  if (!architecture || !config) return {};

  return {
    schemaVersion: root.schemaVersion ?? config.schemaVersion ?? architecture.schemaVersion ?? 1,
    name: config.name ?? architecture.name,
    seed: config.seed,
    endTime: config.endTime,
    metricsWindowSize: config.metricsWindowSize ?? 1,
    components: architecture.components,
    connections: architecture.connections,
    failureScenarios: config.failureScenarios ?? [],
  };
}

function parseComponents(value: unknown, issues: ValidationIssue[]): ScenarioJSON['components'] {
  if (!Array.isArray(value)) {
    addIssue(issues, 'invalid-type', '$.components', 'Expected an array');
    return [];
  }

  const components: ScenarioJSON['components'] = [];
  for (const [index, entry] of value.entries()) {
    const path = `$.components[${index}]`;
    const record = expectRecord(entry, path, issues);
    if (!record) continue;
    const id = readString(record, 'id', `${path}.id`, issues);
    const rawConfig = expectRecord(record.config, `${path}.config`, issues);
    const embeddedType = rawConfig?.type;
    const typeValue = record.type ?? embeddedType;
    const type = readEnumValue(typeValue, COMPONENT_TYPES, `${path}.type`, issues);

    if (
      record.type !== undefined &&
      embeddedType !== undefined &&
      record.type !== embeddedType
    ) {
      addIssue(
        issues,
        'conflicting-value',
        `${path}.config.type`,
        `Config type "${String(embeddedType)}" does not match component type "${String(record.type)}"`,
      );
    }

    if (!id || !type || !rawConfig) continue;
    const config = { ...rawConfig };
    delete config.type;
    validateComponentConfig(type, config, `${path}.config`, issues);
    components.push({ id, type, config } as ScenarioJSON['components'][number]);
  }
  return components;
}

function validateComponentConfig(
  type: ComponentType,
  config: UnknownRecord,
  path: string,
  issues: ValidationIssue[],
): void {
  switch (type) {
    case ComponentType.CLIENT:
      validateTrafficPattern(config.trafficPattern, `${path}.trafficPattern`, issues);
      validateRetryStrategy(config.retryStrategy, `${path}.retryStrategy`, issues);
      readString(config, 'targetComponentId', `${path}.targetComponentId`, issues);
      readOptionalNumber(config, 'timeout', `${path}.timeout`, issues, { min: 0 });
      readOptionalNumber(config, 'numKeys', `${path}.numKeys`, issues, { minExclusive: 0, integer: true });
      break;
    case ComponentType.SERVER:
      validateDistribution(config.serviceTimeDistribution, `${path}.serviceTimeDistribution`, issues);
      readNumber(config, 'concurrencyLimit', `${path}.concurrencyLimit`, issues, { minExclusive: 0, integer: true });
      validateOptionalLoadDependentLatency(config.loadDependentLatency, `${path}.loadDependentLatency`, issues);
      break;
    case ComponentType.DATABASE:
      validateDistribution(config.readLatencyDistribution, `${path}.readLatencyDistribution`, issues);
      validateDistribution(config.writeLatencyDistribution, `${path}.writeLatencyDistribution`, issues);
      readNumber(config, 'connectionPoolSize', `${path}.connectionPoolSize`, issues, { minExclusive: 0, integer: true });
      validateOptionalLoadDependentLatency(config.loadDependentLatency, `${path}.loadDependentLatency`, issues);
      break;
    case ComponentType.CACHE:
      readNumber(config, 'hitRate', `${path}.hitRate`, issues, { min: 0, max: 1 });
      readString(config, 'downstreamComponentId', `${path}.downstreamComponentId`, issues);
      readOptionalNumber(config, 'ttl', `${path}.ttl`, issues, { min: 0 });
      readOptionalNumber(config, 'maxSize', `${path}.maxSize`, issues, { min: 0, integer: true });
      readOptionalEnum(
        config,
        'evictionPolicy',
        [CacheEvictionPolicy.FIFO, CacheEvictionPolicy.LRU],
        `${path}.evictionPolicy`,
        issues,
      );
      break;
    case ComponentType.LOAD_BALANCER:
      readEnum(
        config,
        'strategy',
        [
          LoadBalancerStrategy.ROUND_ROBIN,
          LoadBalancerStrategy.RANDOM,
          LoadBalancerStrategy.LEAST_CONNECTIONS,
        ],
        `${path}.strategy`,
        issues,
      );
      break;
    case ComponentType.QUEUE: {
      const capacity = readOptionalNumber(config, 'maxCapacity', `${path}.maxCapacity`, issues, { min: 0, integer: true });
      readOptionalNumber(config, 'maxConcurrency', `${path}.maxConcurrency`, issues, { minExclusive: 0, integer: true });
      const threshold = readOptionalNumber(
        config,
        'loadSheddingThreshold',
        `${path}.loadSheddingThreshold`,
        issues,
        { min: 0, integer: true },
      );
      if (capacity !== undefined && threshold !== undefined && threshold > capacity) {
        addIssue(
          issues,
          'out-of-range',
          `${path}.loadSheddingThreshold`,
          'Must be less than or equal to maxCapacity',
        );
      }
      readOptionalEnum(
        config,
        'ordering',
        [QueueOrdering.FIFO, QueueOrdering.LIFO],
        `${path}.ordering`,
        issues,
      );
      break;
    }
    case ComponentType.THROTTLE:
      validateThrottleMode(config.mode, `${path}.mode`, issues);
      break;
  }
}

function validateTrafficPattern(value: unknown, path: string, issues: ValidationIssue[]): void {
  const record = expectRecord(value, path, issues);
  if (!record) return;
  const type = readEnum(
    record,
    'type',
    [
      TrafficPatternType.OPEN_LOOP,
      TrafficPatternType.CLOSED_LOOP,
      TrafficPatternType.RAMPING,
      TrafficPatternType.BURST,
    ],
    `${path}.type`,
    issues,
  );
  switch (type) {
    case TrafficPatternType.OPEN_LOOP:
      readNumber(record, 'meanArrivalRate', `${path}.meanArrivalRate`, issues, { min: 0 });
      readOptionalNumber(record, 'rampUpTime', `${path}.rampUpTime`, issues, { min: 0 });
      break;
    case TrafficPatternType.CLOSED_LOOP:
      readNumber(record, 'thinkTime', `${path}.thinkTime`, issues, { min: 0 });
      readNumber(record, 'maxConcurrency', `${path}.maxConcurrency`, issues, { minExclusive: 0, integer: true });
      break;
    case TrafficPatternType.RAMPING:
      readNumber(record, 'startRate', `${path}.startRate`, issues, { min: 0 });
      readNumber(record, 'endRate', `${path}.endRate`, issues, { min: 0 });
      readNumber(record, 'duration', `${path}.duration`, issues, { minExclusive: 0 });
      break;
    case TrafficPatternType.BURST:
      readNumber(record, 'count', `${path}.count`, issues, { min: 0, integer: true });
      readNumber(record, 'atTime', `${path}.atTime`, issues, { min: 0 });
      break;
  }
}

function validateRetryStrategy(value: unknown, path: string, issues: ValidationIssue[]): void {
  const record = expectRecord(value, path, issues);
  if (!record) return;
  const type = readEnum(
    record,
    'type',
    [
      RetryStrategyType.NONE,
      RetryStrategyType.FIXED_N,
      RetryStrategyType.TOKEN_BUCKET,
      RetryStrategyType.CIRCUIT_BREAKER,
    ],
    `${path}.type`,
    issues,
  );
  switch (type) {
    case RetryStrategyType.FIXED_N:
      readNumber(record, 'maxRetries', `${path}.maxRetries`, issues, { min: 0, integer: true });
      break;
    case RetryStrategyType.TOKEN_BUCKET:
      readNumber(record, 'capacity', `${path}.capacity`, issues, { min: 0 });
      readNumber(record, 'depositAmount', `${path}.depositAmount`, issues, { min: 0 });
      break;
    case RetryStrategyType.CIRCUIT_BREAKER:
      readNumber(record, 'windowSize', `${path}.windowSize`, issues, { minExclusive: 0 });
      readNumber(record, 'failureThreshold', `${path}.failureThreshold`, issues, { min: 0, max: 1 });
      readNumber(record, 'maxRetries', `${path}.maxRetries`, issues, { min: 0, integer: true });
      break;
  }
}

function validateDistribution(value: unknown, path: string, issues: ValidationIssue[]): void {
  const record = expectRecord(value, path, issues);
  if (!record) return;
  const type = readEnum(
    record,
    'type',
    [DistributionType.UNIFORM, DistributionType.EXPONENTIAL, DistributionType.LOG_NORMAL],
    `${path}.type`,
    issues,
  );
  switch (type) {
    case DistributionType.UNIFORM: {
      const min = readNumber(record, 'min', `${path}.min`, issues, { min: 0 });
      const max = readNumber(record, 'max', `${path}.max`, issues, { min: 0 });
      if (min !== undefined && max !== undefined && max < min) {
        addIssue(issues, 'out-of-range', `${path}.max`, 'Must be greater than or equal to min');
      }
      break;
    }
    case DistributionType.EXPONENTIAL:
      readNumber(record, 'mean', `${path}.mean`, issues, { minExclusive: 0 });
      break;
    case DistributionType.LOG_NORMAL:
      readNumber(record, 'mu', `${path}.mu`, issues);
      readNumber(record, 'sigma', `${path}.sigma`, issues, { min: 0 });
      break;
  }
}

function validateOptionalLoadDependentLatency(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): void {
  if (value === undefined) return;
  const record = expectRecord(value, path, issues);
  if (!record) return;
  const mode = readEnum(
    record,
    'mode',
    [
      LoadDependentLatencyMode.LINEAR,
      LoadDependentLatencyMode.POLYNOMIAL,
      LoadDependentLatencyMode.EXPONENTIAL,
    ],
    `${path}.mode`,
    issues,
  );
  readNumber(record, 'factor', `${path}.factor`, issues, { min: 0 });
  if (mode === LoadDependentLatencyMode.POLYNOMIAL) {
    readOptionalNumber(record, 'exponent', `${path}.exponent`, issues, { minExclusive: 0 });
  }
}

function validateThrottleMode(value: unknown, path: string, issues: ValidationIssue[]): void {
  const record = expectRecord(value, path, issues);
  if (!record) return;
  const type = readEnum(
    record,
    'type',
    [ThrottleModeType.DISABLED, ThrottleModeType.CONCURRENCY, ThrottleModeType.RPS],
    `${path}.type`,
    issues,
  );
  if (type === ThrottleModeType.CONCURRENCY) {
    readNumber(record, 'maxConcurrency', `${path}.maxConcurrency`, issues, { minExclusive: 0, integer: true });
  } else if (type === ThrottleModeType.RPS) {
    readNumber(record, 'maxRps', `${path}.maxRps`, issues, { min: 0 });
    readNumber(record, 'ewmaHalfLife', `${path}.ewmaHalfLife`, issues, { minExclusive: 0 });
  }
}

function parseConnections(value: unknown, issues: ValidationIssue[]): ScenarioJSON['connections'] {
  if (!Array.isArray(value)) {
    addIssue(issues, 'invalid-type', '$.connections', 'Expected an array');
    return [];
  }
  return value.flatMap((entry, index) => {
    const path = `$.connections[${index}]`;
    const record = expectRecord(entry, path, issues);
    if (!record) return [];
    const id = readString(record, 'id', `${path}.id`, issues);
    const sourceId = readString(record, 'sourceId', `${path}.sourceId`, issues);
    const targetId = readString(record, 'targetId', `${path}.targetId`, issues);
    return id && sourceId && targetId ? [{ id, sourceId, targetId }] : [];
  });
}

function parseFailures(value: unknown, issues: ValidationIssue[]): FailureScenario[] {
  if (!Array.isArray(value)) {
    addIssue(issues, 'invalid-type', '$.failureScenarios', 'Expected an array');
    return [];
  }
  const failures: FailureScenario[] = [];
  for (const [index, entry] of value.entries()) {
    const path = `$.failureScenarios[${index}]`;
    const record = expectRecord(entry, path, issues);
    if (!record) continue;
    const type = readEnumValue(record.type, FAILURE_TYPES, `${path}.type`, issues);
    const triggerTime = readNumber(record, 'triggerTime', `${path}.triggerTime`, issues, { min: 0 });
    if (!type || triggerTime === undefined) continue;

    switch (type) {
      case FailureType.SERVER_CRASH: {
        const targetId = readString(record, 'targetId', `${path}.targetId`, issues);
        const recoveryTime = readNumber(record, 'recoveryTime', `${path}.recoveryTime`, issues, { min: 0 });
        if (recoveryTime !== undefined && recoveryTime < triggerTime) {
          addIssue(issues, 'out-of-range', `${path}.recoveryTime`, 'Must be >= triggerTime');
        }
        if (targetId && recoveryTime !== undefined) {
          failures.push({ type, targetId, triggerTime, recoveryTime });
        }
        break;
      }
      case FailureType.LATENCY_SPIKE: {
        const targetId = readString(record, 'targetId', `${path}.targetId`, issues);
        const duration = readNumber(record, 'duration', `${path}.duration`, issues, { min: 0 });
        const factor = readNumber(record, 'factor', `${path}.factor`, issues, { min: 0 });
        if (targetId && duration !== undefined && factor !== undefined) {
          failures.push({ type, targetId, triggerTime, duration, factor });
        }
        break;
      }
      case FailureType.CPU_REDUCTION: {
        const targetId = readString(record, 'targetId', `${path}.targetId`, issues);
        const duration = readNumber(record, 'duration', `${path}.duration`, issues, { min: 0 });
        const reductionPercent = readNumber(
          record,
          'reductionPercent',
          `${path}.reductionPercent`,
          issues,
          { min: 0, max: 100 },
        );
        if (targetId && duration !== undefined && reductionPercent !== undefined) {
          failures.push({ type, targetId, triggerTime, duration, reductionPercent });
        }
        break;
      }
      case FailureType.NETWORK_PARTITION: {
        const connectionId = readString(record, 'connectionId', `${path}.connectionId`, issues);
        const duration = readNumber(record, 'duration', `${path}.duration`, issues, { min: 0 });
        if (connectionId && duration !== undefined) {
          failures.push({ type, connectionId, triggerTime, duration });
        }
        break;
      }
      case FailureType.CACHE_FLUSH: {
        const targetId = readString(record, 'targetId', `${path}.targetId`, issues);
        if (targetId) failures.push({ type, targetId, triggerTime });
        break;
      }
      case FailureType.RANDOM_ERROR: {
        const targetId = readString(record, 'targetId', `${path}.targetId`, issues);
        const duration = readNumber(record, 'duration', `${path}.duration`, issues, { min: 0 });
        const errorRate = readNumber(record, 'errorRate', `${path}.errorRate`, issues, { min: 0, max: 1 });
        if (targetId && duration !== undefined && errorRate !== undefined) {
          failures.push({ type, targetId, triggerTime, duration, errorRate });
        }
        break;
      }
    }
  }
  return failures;
}

function validateReferencesAndTopology(document: ScenarioJSON, issues: ValidationIssue[]): void {
  const componentById = new Map<string, ScenarioJSON['components'][number]>();
  for (const [index, component] of document.components.entries()) {
    if (componentById.has(component.id)) {
      addIssue(issues, 'duplicate-id', `$.components[${index}].id`, `Duplicate component id "${component.id}"`);
    } else {
      componentById.set(component.id, component);
    }
  }

  const connectionById = new Map<string, ScenarioJSON['connections'][number]>();
  const outgoing = new Map<string, ScenarioJSON['connections']>();
  const pairs = new Set<string>();
  for (const [index, connection] of document.connections.entries()) {
    const path = `$.connections[${index}]`;
    if (connectionById.has(connection.id)) {
      addIssue(issues, 'duplicate-id', `${path}.id`, `Duplicate connection id "${connection.id}"`);
    } else {
      connectionById.set(connection.id, connection);
    }
    const source = componentById.get(connection.sourceId);
    const target = componentById.get(connection.targetId);
    if (!source) addIssue(issues, 'unknown-reference', `${path}.sourceId`, `Unknown component "${connection.sourceId}"`);
    if (!target) addIssue(issues, 'unknown-reference', `${path}.targetId`, `Unknown component "${connection.targetId}"`);
    if (
      source &&
      (source.type === ComponentType.SERVER || source.type === ComponentType.DATABASE)
    ) {
      addIssue(issues, 'invalid-topology', `${path}.sourceId`, `${source.type} components are terminal`);
    }
    if (target?.type === ComponentType.CLIENT) {
      addIssue(issues, 'invalid-topology', `${path}.targetId`, 'Client components cannot be connection targets');
    }
    const pair = `${connection.sourceId}\0${connection.targetId}`;
    if (pairs.has(pair)) {
      addIssue(issues, 'invalid-topology', path, 'Duplicate source/target connection');
    }
    pairs.add(pair);
    const list = outgoing.get(connection.sourceId) ?? [];
    list.push(connection);
    outgoing.set(connection.sourceId, list);
  }

  detectConnectionCycles(document, componentById, issues);

  for (const [index, component] of document.components.entries()) {
    const path = `$.components[${index}]`;
    const links = outgoing.get(component.id) ?? [];
    if (component.type === ComponentType.LOAD_BALANCER && links.length < 1) {
      addIssue(issues, 'invalid-topology', path, 'Load balancer requires at least one downstream connection');
    }
    if (
      (component.type === ComponentType.CLIENT ||
        component.type === ComponentType.CACHE ||
        component.type === ComponentType.QUEUE ||
        component.type === ComponentType.THROTTLE) &&
      links.length !== 1
    ) {
      addIssue(issues, 'invalid-topology', path, `${component.type} requires exactly one downstream connection`);
    }
    if (component.type === ComponentType.CLIENT && links.length === 1) {
      const configured = component.config.targetComponentId;
      if (configured !== links[0]?.targetId) {
        addIssue(
          issues,
          'conflicting-value',
          `${path}.config.targetComponentId`,
          `Expected "${links[0]?.targetId}" from the connection graph`,
        );
      }
    }
    if (component.type === ComponentType.CACHE && links.length === 1) {
      const configured = component.config.downstreamComponentId;
      if (configured !== links[0]?.targetId) {
        addIssue(
          issues,
          'conflicting-value',
          `${path}.config.downstreamComponentId`,
          `Expected "${links[0]?.targetId}" from the connection graph`,
        );
      }
    }
  }

  for (const [index, failure] of document.failureScenarios.entries()) {
    const path = `$.failureScenarios[${index}]`;
    if (failure.type === FailureType.NETWORK_PARTITION) {
      if (!connectionById.has(failure.connectionId)) {
        addIssue(issues, 'unknown-reference', `${path}.connectionId`, `Unknown connection "${failure.connectionId}"`);
      }
      continue;
    }
    const target = componentById.get(failure.targetId);
    if (!target) {
      addIssue(issues, 'unknown-reference', `${path}.targetId`, `Unknown component "${failure.targetId}"`);
      continue;
    }
    const valid =
      ((failure.type === FailureType.SERVER_CRASH ||
        failure.type === FailureType.LATENCY_SPIKE) &&
        (target.type === ComponentType.SERVER || target.type === ComponentType.DATABASE)) ||
      (failure.type === FailureType.CPU_REDUCTION && target.type === ComponentType.SERVER) ||
      (failure.type === FailureType.CACHE_FLUSH && target.type === ComponentType.CACHE) ||
      (failure.type === FailureType.RANDOM_ERROR &&
        (target.type === ComponentType.SERVER || target.type === ComponentType.LOAD_BALANCER));
    if (!valid) {
      addIssue(
        issues,
        'invalid-topology',
        `${path}.targetId`,
        `${failure.type} cannot target a ${target.type} component`,
      );
    }
  }
}

function detectConnectionCycles(
  document: ScenarioJSON,
  componentById: ReadonlyMap<string, ScenarioJSON['components'][number]>,
  issues: ValidationIssue[],
): void {
  const adjacency = new Map<string, string[]>();
  for (const connection of document.connections) {
    if (!componentById.has(connection.sourceId) || !componentById.has(connection.targetId)) continue;
    const targets = adjacency.get(connection.sourceId) ?? [];
    targets.push(connection.targetId);
    adjacency.set(connection.sourceId, targets);
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const path: string[] = [];

  const visit = (id: string): boolean => {
    if (visiting.has(id)) {
      const cycleStart = path.indexOf(id);
      const cycle = [...path.slice(cycleStart), id].join(' -> ');
      addIssue(issues, 'invalid-topology', '$.connections', `Connection graph contains a cycle: ${cycle}`);
      return true;
    }
    if (visited.has(id)) return false;
    visiting.add(id);
    path.push(id);
    for (const targetId of adjacency.get(id) ?? []) {
      if (visit(targetId)) return true;
    }
    path.pop();
    visiting.delete(id);
    visited.add(id);
    return false;
  };

  for (const component of document.components) {
    if (visit(component.id)) return;
  }
}

interface NumberRules {
  min?: number;
  minExclusive?: number;
  max?: number;
  integer?: boolean;
}

function readNumber(
  record: UnknownRecord,
  key: string,
  path: string,
  issues: ValidationIssue[],
  rules: NumberRules = {},
): number | undefined {
  if (!(key in record)) {
    addIssue(issues, 'missing-field', path, 'Required field is missing');
    return undefined;
  }
  const value = record[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    addIssue(issues, 'invalid-type', path, 'Expected a finite number');
    return undefined;
  }
  validateNumberRange(value, path, issues, rules);
  return value;
}

function readOptionalNumber(
  record: UnknownRecord,
  key: string,
  path: string,
  issues: ValidationIssue[],
  rules: NumberRules = {},
): number | undefined {
  if (record[key] === undefined) return undefined;
  return readNumber(record, key, path, issues, rules);
}

function validateNumberRange(
  value: number,
  path: string,
  issues: ValidationIssue[],
  rules: NumberRules,
): void {
  if (rules.integer && !Number.isInteger(value)) {
    addIssue(issues, 'out-of-range', path, 'Expected an integer');
  }
  if (rules.min !== undefined && value < rules.min) {
    addIssue(issues, 'out-of-range', path, `Must be greater than or equal to ${rules.min}`);
  }
  if (rules.minExclusive !== undefined && value <= rules.minExclusive) {
    addIssue(issues, 'out-of-range', path, `Must be greater than ${rules.minExclusive}`);
  }
  if (rules.max !== undefined && value > rules.max) {
    addIssue(issues, 'out-of-range', path, `Must be less than or equal to ${rules.max}`);
  }
}

function readString(
  record: UnknownRecord,
  key: string,
  path: string,
  issues: ValidationIssue[],
): string | undefined {
  if (!(key in record)) {
    addIssue(issues, 'missing-field', path, 'Required field is missing');
    return undefined;
  }
  const value = record[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    addIssue(issues, 'invalid-type', path, 'Expected a non-empty string');
    return undefined;
  }
  return value;
}

function readEnum<const T extends readonly string[]>(
  record: UnknownRecord,
  key: string,
  allowed: T,
  path: string,
  issues: ValidationIssue[],
): T[number] | undefined {
  if (!(key in record)) {
    addIssue(issues, 'missing-field', path, 'Required field is missing');
    return undefined;
  }
  return readEnumValue(record[key], allowed, path, issues);
}

function readOptionalEnum<const T extends readonly string[]>(
  record: UnknownRecord,
  key: string,
  allowed: T,
  path: string,
  issues: ValidationIssue[],
): T[number] | undefined {
  if (record[key] === undefined) return undefined;
  return readEnumValue(record[key], allowed, path, issues);
}

function readEnumValue<const T extends readonly string[]>(
  value: unknown,
  allowed: T,
  path: string,
  issues: ValidationIssue[],
): T[number] | undefined {
  if (typeof value !== 'string' || !allowed.includes(value as T[number])) {
    addIssue(issues, 'unsupported-value', path, `Expected one of: ${allowed.join(', ')}`);
    return undefined;
  }
  return value as T[number];
}

function expectRecord(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): UnknownRecord | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    addIssue(issues, 'invalid-type', path, 'Expected an object');
    return undefined;
  }
  return value as UnknownRecord;
}

function addIssue(
  issues: ValidationIssue[],
  code: ValidationIssueCode | `${ValidationIssueCode}`,
  path: string,
  message: string,
): void {
  issues.push({ code: code as ValidationIssueCode, path, message });
}

function clone<T>(value: T): T {
  return structuredClone(value);
}
