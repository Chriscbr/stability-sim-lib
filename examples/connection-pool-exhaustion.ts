import {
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
 * Connection Pool Exhaustion
 *
 * A DB latency spike drains the connection pool. Backed-up requests and retries keep the pool
 * saturated long after the spike ends.
 */
export function createScenario(): Scenario {
  const scenario = new Scenario({
    name: 'Connection Pool Exhaustion',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 42,
  });

  const client = scenario.add(new Client('client-1', {
    trafficPattern: Traffic.openLoop({ meanArrivalRate: 150 }),
    retryStrategy: Retry.fixedN({ maxRetries: 2 }),
    timeout: 1.5,
  }));
  const queue = scenario.add(new Queue('queue-1', {
    maxCapacity: 500,
    maxConcurrency: 50,
  }));
  const database = scenario.add(new Database('db-1', {
    readLatencyDistribution: Distribution.exponential({ mean: 0.005 }),
    writeLatencyDistribution: Distribution.exponential({ mean: 0.01 }),
    connectionPoolSize: 20,
    loadDependentLatency: LoadDependentLatency.polynomial({ factor: 4, exponent: 3 }),
  }));

  client.sendsTo(queue, { id: 'conn-1' });
  // Servers are terminal in this engine. Routing the queue directly to the
  // database makes the original example's pool and DB failure operational.
  queue.sendsTo(database, { id: 'conn-2' });

  scenario.addFailure(new LatencySpike(database, {
    triggerTime: 8,
    duration: 5,
    factor: 15,
  }));

  return scenario;
}

function main() {
  const result = createScenario().run({ snapshotInterval: 1 });
  printSummary('Connection Pool Exhaustion', result);
  return result;
}

if (import.meta.main) main();
