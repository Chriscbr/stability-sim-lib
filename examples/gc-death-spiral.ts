import {
  Client,
  Distribution,
  LoadDependentLatency,
  Queue,
  Retry,
  Scenario,
  Server,
  Traffic,
} from 'stability-sim-lib';
import { printSummary } from './helpers.ts';

/**
 * GC Pressure Death Spiral
 *
 * A traffic burst pushes a server past its GC tipping point. Exponential latency scaling causes
 * timeouts, retries amplify load, and the system cannot recover.
 */
export function createScenario(): Scenario {
  const scenario = new Scenario({
    name: 'GC Pressure Death Spiral',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 42,
  });

  const steadyTraffic = scenario.add(new Client('client-1', {
    trafficPattern: Traffic.openLoop({ meanArrivalRate: 80 }),
    retryStrategy: Retry.fixedN({ maxRetries: 3 }),
    timeout: 1,
  }));
  const trafficBurst = scenario.add(new Client('client-2', {
    trafficPattern: Traffic.burst({ count: 100, atTime: 10 }),
    retryStrategy: Retry.none(),
  }));
  const queue = scenario.add(new Queue('queue-1', {
    maxCapacity: 200,
    maxConcurrency: 10,
  }));
  const server = scenario.add(new Server('srv-1', {
    serviceTimeDistribution: Distribution.exponential({ mean: 0.008 }),
    concurrencyLimit: 10,
    loadDependentLatency: LoadDependentLatency.exponential({ factor: 4 }),
  }));

  steadyTraffic.sendsTo(queue, { id: 'conn-1' });
  trafficBurst.sendsTo(queue, { id: 'conn-2' });
  queue.sendsTo(server, { id: 'conn-3' });

  return scenario;
}

function main() {
  const result = createScenario().run({ snapshotInterval: 1 });
  printSummary('GC Pressure Death Spiral', result);
  return result;
}

if (import.meta.main) main();
