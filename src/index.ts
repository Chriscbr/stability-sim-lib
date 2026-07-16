import { Distribution as DistributionFactory } from './builder/distribution.ts';
import {
  LoadDependentLatency as LoadDependentLatencyFactory,
} from './builder/load-dependent-latency.ts';
import { ThrottleMode as ThrottleModeFactory } from './builder/throttle-mode.ts';
import type {
  Distribution as DistributionConfig,
  LoadDependentLatency as LoadDependentLatencyConfig,
  ThrottleMode as ThrottleModeConfig,
} from './types/configs.ts';

export {
  Cache,
  Client,
  Component,
  Database,
  LoadBalancer,
  Queue,
  Server,
  Throttle,
} from './builder/components.ts';
export type {
  AnyComponent,
  CacheProps,
  ClientProps,
  ConnectableComponent,
  DatabaseProps,
  LoadBalancerProps,
  QueueProps,
  ServerProps,
  TargetComponent,
  TerminalComponent,
  ThrottleProps,
} from './builder/components.ts';
export { ComponentType } from './types/components.ts';

export { Connection } from './builder/connection.ts';
export type { ConnectionOptions } from './builder/connection.ts';

export { Traffic } from './builder/traffic.ts';
export type {
  BurstTraffic,
  BurstTrafficProps,
  ClosedLoopTraffic,
  ClosedLoopTrafficProps,
  OpenLoopTraffic,
  OpenLoopTrafficProps,
  RampingTraffic,
  RampingTrafficProps,
} from './builder/traffic.ts';

export { Retry } from './builder/retry.ts';
export type {
  CircuitBreakerRetry,
  CircuitBreakerRetryProps,
  FixedNRetry,
  FixedNRetryProps,
  NoRetry,
  TokenBucketRetry,
  TokenBucketRetryProps,
} from './builder/retry.ts';

export const Distribution = DistributionFactory;
export type Distribution = DistributionConfig;
export type {
  ExponentialDistribution,
  ExponentialDistributionProps,
  LogNormalDistribution,
  LogNormalDistributionProps,
  UniformDistribution,
  UniformDistributionProps,
} from './builder/distribution.ts';

export const LoadDependentLatency = LoadDependentLatencyFactory;
export type LoadDependentLatency = LoadDependentLatencyConfig;
export type {
  ExponentialLoadDependentLatency,
  ExponentialLoadDependentLatencyProps,
  LinearLoadDependentLatency,
  LinearLoadDependentLatencyProps,
  PolynomialLoadDependentLatency,
  PolynomialLoadDependentLatencyProps,
} from './builder/load-dependent-latency.ts';

export const ThrottleMode = ThrottleModeFactory;
export type ThrottleMode = ThrottleModeConfig;
export type {
  ConcurrencyThrottleMode,
  ConcurrencyThrottleModeProps,
  DisabledThrottleMode,
  RpsThrottleMode,
  RpsThrottleModeProps,
} from './builder/throttle-mode.ts';

export {
  CacheFlush,
  CpuReduction,
  Failure,
  LatencySpike,
  NetworkPartition,
  RandomError,
  ServerCrash,
} from './builder/failures.ts';
export type {
  AnyFailure,
  CacheFlushProps,
  CpuReductionProps,
  LatencySpikeProps,
  NetworkPartitionProps,
  RandomErrorProps,
  ServerCrashProps,
} from './builder/failures.ts';

export { Scenario } from './builder/scenario.ts';
export type { ScenarioOptions } from './builder/scenario.ts';
export {
  ScenarioValidationError,
  ValidationIssueCode,
} from './builder/validation.ts';
export type {
  ValidationIssue,
} from './builder/validation.ts';

export { Simulation } from './simulation.ts';
export { SimulationStatus } from './engine/simulation-engine.ts';
export type {
  RunOptions,
  SimulationResult,
  SnapshotOptions,
} from './simulation.ts';

export {
  CacheEvictionPolicy,
  DistributionType,
  LoadBalancerStrategy,
  LoadDependentLatencyMode,
  QueueOrdering,
  RetryStrategyType,
  ThrottleModeType,
  TrafficPatternType,
} from './types/configs.ts';
export type {
  CacheConfig,
  ClientConfig,
  DatabaseConfig,
  LoadBalancerConfig,
  QueueConfig,
  RetryStrategy,
  ServerConfig,
  ThrottleConfig,
  TrafficPattern,
} from './types/configs.ts';
export { FailureType } from './types/failures.ts';
export type { FailureScenario } from './types/failures.ts';
export { EventKind } from './types/events.ts';
export type {
  ComponentJSON,
  SavedScenarioJSON,
  ScenarioJSON,
} from './types/scenario.ts';
export type {
  LatencyPercentiles,
  MetricSnapshot,
  TimeSeriesPoint,
} from './types/metrics.ts';
