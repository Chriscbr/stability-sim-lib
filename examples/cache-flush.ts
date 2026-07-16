import {
  Cache,
  CacheEvictionPolicy,
  CacheFlush,
  Client,
  Database,
  Distribution,
  LoadDependentLatency,
  Retry,
  Scenario,
  Traffic,
} from 'stability-sim-lib';
import { printSummary } from './helpers.ts';

/**
 * Cache Flush Metastability
 *
 * Flushing a warm cache floods the database with misses. Load-dependent latency causes
 * timeouts before responses return, preventing cache refill — a metastable failure.
 */
export function createScenario(): Scenario {
  const scenario = new Scenario({
    name: 'Cache Flush Metastability',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 77,
  });

  const client = scenario.add(new Client('client-1', {
    trafficPattern: Traffic.openLoop({
      meanArrivalRate: 300,
      rampUpTime: 8,
    }),
    retryStrategy: Retry.fixedN({ maxRetries: 2 }),
    timeout: 2,
    numKeys: 50,
  }));
  const cache = scenario.add(new Cache('cache-1', {
    hitRate: 0,
    ttl: 30,
    maxSize: 200,
    evictionPolicy: CacheEvictionPolicy.LRU,
  }));
  const database = scenario.add(new Database('db-1', {
    readLatencyDistribution: Distribution.exponential({ mean: 0.5 }),
    writeLatencyDistribution: Distribution.exponential({ mean: 0.5 }),
    connectionPoolSize: 30,
    loadDependentLatency: LoadDependentLatency.polynomial({ factor: 5, exponent: 3 }),
  }));

  client.sendsTo(cache, { id: 'conn-1' });
  cache.sendsTo(database, { id: 'conn-2' });

  scenario.addFailure(new CacheFlush(cache, { triggerTime: 10 }));

  return scenario;
}

function main() {
  const result = createScenario().run({ snapshotInterval: 1 });
  printSummary('Cache Flush Metastability', result);
  return result;
}

if (import.meta.main) main();
