import {
  Cache,
  CacheEvictionPolicy,
  Client,
  Database,
  Distribution,
  LatencySpike,
  LoadDependentLatency,
  Queue,
  Retry,
  Scenario,
  Traffic,
} from 'stability-sim-lib';
import { printSummary } from './helpers.ts';

/**
 * Cache Stampede
 *
 * A database latency spike causes cache-miss traffic to overwhelm a bounded queue and database.
 * Demonstrates how TTL expiry and queue buildup create a stampede feedback loop.
 */
export function createScenario(): Scenario {
  const scenario = new Scenario({
    name: 'Cache Stampede',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 123,
  });

  const client = scenario.add(new Client('client-1', {
    trafficPattern: Traffic.openLoop({ meanArrivalRate: 200 }),
    retryStrategy: Retry.fixedN({ maxRetries: 1 }),
    timeout: 2,
    numKeys: 100,
  }));
  const cache = scenario.add(new Cache('cache-1', {
    hitRate: 0,
    ttl: 5,
    maxSize: 80,
    evictionPolicy: CacheEvictionPolicy.LRU,
  }));
  const queue = scenario.add(new Queue('queue-1', {
    maxCapacity: 100,
    maxConcurrency: 20,
    loadSheddingThreshold: 80,
  }));
  const database = scenario.add(new Database('db-1', {
    readLatencyDistribution: Distribution.exponential({ mean: 0.005 }),
    writeLatencyDistribution: Distribution.exponential({ mean: 0.01 }),
    connectionPoolSize: 20,
    loadDependentLatency: LoadDependentLatency.polynomial({ factor: 3, exponent: 2 }),
  }));

  client.sendsTo(cache, { id: 'conn-1' });
  cache.sendsTo(queue, { id: 'conn-2' });
  queue.sendsTo(database, { id: 'conn-3' });

  scenario.addFailure(new LatencySpike(database, {
    triggerTime: 10,
    duration: 5,
    factor: 20,
  }));

  return scenario;
}

function main() {
  const result = createScenario().run({ snapshotInterval: 1 });
  printSummary('Cache Stampede', result);
  return result;
}

if (import.meta.main) main();
