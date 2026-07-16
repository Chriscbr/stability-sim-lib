import {
  Client,
  Distribution,
  Queue,
  Retry,
  Scenario,
  Server,
  Traffic,
} from 'stability-sim-lib';
import { printSummary } from './helpers.ts';

/**
 * Timeout Cascade at High Utilization
 *
 * A server running at approximately 100% utilization with exponential service times causes
 * periodic queue buildup and client timeouts — intermittent unavailability with no failure.
 */
export function createScenario(): Scenario {
  const scenario = new Scenario({
    name: 'Timeout Cascade at High Utilization',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 1_031_691_469,
  });

  const client = scenario.add(new Client('client-1', {
    trafficPattern: Traffic.openLoop({ meanArrivalRate: 100 }),
    retryStrategy: Retry.none(),
    timeout: 1,
  }));
  const queue = scenario.add(new Queue('queue-1', {
    maxConcurrency: 10,
  }));
  const server = scenario.add(new Server('srv-1', {
    serviceTimeDistribution: Distribution.exponential({ mean: 0.1 }),
    concurrencyLimit: 10,
  }));

  client.sendsTo(queue, { id: 'conn-1' });
  queue.sendsTo(server, { id: 'conn-2' });

  return scenario;
}

function main() {
  const result = createScenario().run({ snapshotInterval: 1 });
  printSummary('Timeout Cascade at High Utilization', result);
  return result;
}

if (import.meta.main) main();
