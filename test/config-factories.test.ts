import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CacheEvictionPolicy,
  ComponentType,
  Distribution,
  DistributionType,
  EventKind,
  FailureType,
  LoadBalancerStrategy,
  LoadDependentLatency,
  LoadDependentLatencyMode,
  QueueOrdering,
  Retry,
  RetryStrategyType,
  SimulationStatus,
  ThrottleMode,
  ThrottleModeType,
  Traffic,
  TrafficPatternType,
  ValidationIssueCode,
} from '../src/index.ts';

test('public enums preserve their stable serialized values', () => {
  assert.equal(CacheEvictionPolicy.LRU, 'lru');
  assert.equal(ComponentType.LOAD_BALANCER, 'load-balancer');
  assert.equal(DistributionType.LOG_NORMAL, 'log-normal');
  assert.equal(EventKind.FAILURE_INJECT, 'failure-inject');
  assert.equal(FailureType.SERVER_CRASH, 'server-crash');
  assert.equal(LoadBalancerStrategy.LEAST_CONNECTIONS, 'least-connections');
  assert.equal(LoadDependentLatencyMode.POLYNOMIAL, 'polynomial');
  assert.equal(QueueOrdering.LIFO, 'lifo');
  assert.equal(RetryStrategyType.CIRCUIT_BREAKER, 'circuit-breaker');
  assert.equal(SimulationStatus.COMPLETED, 'completed');
  assert.equal(ThrottleModeType.CONCURRENCY, 'concurrency');
  assert.equal(TrafficPatternType.OPEN_LOOP, 'open-loop');
  assert.equal(ValidationIssueCode.INVALID_TOPOLOGY, 'invalid-topology');
});

test('Traffic exposes every typed traffic pattern', () => {
  assert.deepEqual(
    Traffic.openLoop({ meanArrivalRate: 20, rampUpTime: 2 }),
    { type: TrafficPatternType.OPEN_LOOP, meanArrivalRate: 20, rampUpTime: 2 },
  );
  assert.deepEqual(
    Traffic.closedLoop({ thinkTime: 0.5, maxConcurrency: 10 }),
    { type: TrafficPatternType.CLOSED_LOOP, thinkTime: 0.5, maxConcurrency: 10 },
  );
  assert.deepEqual(
    Traffic.ramping({ startRate: 5, endRate: 50, duration: 10 }),
    { type: TrafficPatternType.RAMPING, startRate: 5, endRate: 50, duration: 10 },
  );
  assert.deepEqual(
    Traffic.burst({ count: 100, atTime: 3 }),
    { type: TrafficPatternType.BURST, count: 100, atTime: 3 },
  );
});

test('Retry exposes every typed retry strategy', () => {
  assert.deepEqual(Retry.none(), { type: RetryStrategyType.NONE });
  assert.deepEqual(
    Retry.fixedN({ maxRetries: 2 }),
    { type: RetryStrategyType.FIXED_N, maxRetries: 2 },
  );
  assert.deepEqual(
    Retry.tokenBucket({ capacity: 10, depositAmount: 1 }),
    { type: RetryStrategyType.TOKEN_BUCKET, capacity: 10, depositAmount: 1 },
  );
  assert.deepEqual(
    Retry.circuitBreaker({
      windowSize: 10,
      failureThreshold: 0.5,
      maxRetries: 1,
    }),
    {
      type: RetryStrategyType.CIRCUIT_BREAKER,
      windowSize: 10,
      failureThreshold: 0.5,
      maxRetries: 1,
    },
  );
});

test('Distribution exposes every probability distribution', () => {
  assert.deepEqual(
    Distribution.uniform({ min: 0.1, max: 0.5 }),
    { type: DistributionType.UNIFORM, min: 0.1, max: 0.5 },
  );
  assert.deepEqual(
    Distribution.exponential({ mean: 0.2 }),
    { type: DistributionType.EXPONENTIAL, mean: 0.2 },
  );
  assert.deepEqual(
    Distribution.logNormal({ mu: 0, sigma: 1 }),
    { type: DistributionType.LOG_NORMAL, mu: 0, sigma: 1 },
  );
});

test('LoadDependentLatency exposes every scaling mode', () => {
  assert.deepEqual(
    LoadDependentLatency.linear({ factor: 2 }),
    { mode: LoadDependentLatencyMode.LINEAR, factor: 2 },
  );
  assert.deepEqual(
    LoadDependentLatency.polynomial({ factor: 3, exponent: 2 }),
    { mode: LoadDependentLatencyMode.POLYNOMIAL, factor: 3, exponent: 2 },
  );
  assert.deepEqual(
    LoadDependentLatency.exponential({ factor: 4 }),
    { mode: LoadDependentLatencyMode.EXPONENTIAL, factor: 4 },
  );
});

test('ThrottleMode exposes every throttle mode', () => {
  assert.deepEqual(ThrottleMode.disabled(), { type: ThrottleModeType.DISABLED });
  assert.deepEqual(
    ThrottleMode.concurrency({ maxConcurrency: 5 }),
    { type: ThrottleModeType.CONCURRENCY, maxConcurrency: 5 },
  );
  assert.deepEqual(
    ThrottleMode.rps({ maxRps: 100, ewmaHalfLife: 2 }),
    { type: ThrottleModeType.RPS, maxRps: 100, ewmaHalfLife: 2 },
  );
});

test('factory results are immutable value objects', () => {
  assert.ok(Object.isFrozen(Traffic.openLoop({ meanArrivalRate: 1 })));
  assert.ok(Object.isFrozen(Retry.none()));
  assert.ok(Object.isFrozen(Distribution.exponential({ mean: 1 })));
  assert.ok(Object.isFrozen(LoadDependentLatency.linear({ factor: 1 })));
  assert.ok(Object.isFrozen(ThrottleMode.disabled()));
});
