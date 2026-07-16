import {
  Client,
  Distribution,
  LatencySpike,
  Queue,
  Retry,
  Scenario,
  Server,
  Traffic,
} from 'stability-sim-lib';
import { printSummary } from './helpers.ts';

/**
 * Goodput Collapse (Stale Queue)
 *
 * An 8-second latency spike fills an unbounded queue with stale requests. The server recovers but
 * only has 10% headroom — the backlog takes 45 seconds to drain, all expired work.
 */
export function createScenario(): Scenario {
  const scenario = new Scenario({
    name: 'Goodput Collapse (Stale Queue)',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 271_828,
  });

  const client = scenario.add(new Client('client-1', {
    trafficPattern: Traffic.openLoop({ meanArrivalRate: 90 }),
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

  scenario.addFailure(new LatencySpike(server, {
    triggerTime: 8,
    duration: 8,
    factor: 3,
  }));

  return scenario;
}

function main() {
  const result = createScenario().run({ snapshotInterval: 1 });
  printSummary('Goodput Collapse (Stale Queue)', result);
  return result;
}

if (import.meta.main) main();
