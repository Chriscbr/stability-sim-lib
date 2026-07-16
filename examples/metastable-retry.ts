import {
  Client,
  Distribution,
  LoadBalancer,
  LoadBalancerStrategy,
  Queue,
  Retry,
  Scenario,
  Server,
  ServerCrash,
  Traffic,
} from 'stability-sim-lib';
import { printSummary } from './helpers.ts';

/**
 * Metastable Failure (Retry Storm)
 *
 * A short server crash triggers retry amplification that sustains overload long after recovery.
 * Demonstrates how aggressive retries create a positive feedback loop.
 */
export function createScenario(): Scenario {
  const scenario = new Scenario({
    name: 'Metastable Retry Storm',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 42,
  });

  const client = scenario.add(new Client('client-1', {
    trafficPattern: Traffic.openLoop({ meanArrivalRate: 70 }),
    retryStrategy: Retry.fixedN({ maxRetries: 3 }),
    timeout: 1,
  }));
  const loadBalancer = scenario.add(new LoadBalancer('lb-1', {
    strategy: LoadBalancerStrategy.ROUND_ROBIN,
  }));
  const queueA = scenario.add(new Queue('queue-a', {
    maxCapacity: 10_000,
    maxConcurrency: 5,
  }));
  const queueB = scenario.add(new Queue('queue-b', {
    maxCapacity: 10_000,
    maxConcurrency: 5,
  }));
  const serverA = scenario.add(new Server('srv-1', {
    serviceTimeDistribution: Distribution.exponential({ mean: 0.1 }),
    concurrencyLimit: 5,
  }));
  const serverB = scenario.add(new Server('srv-2', {
    serviceTimeDistribution: Distribution.exponential({ mean: 0.1 }),
    concurrencyLimit: 5,
  }));

  client.sendsTo(loadBalancer, { id: 'conn-1' });
  loadBalancer.routesTo(queueA, { id: 'conn-2' });
  loadBalancer.routesTo(queueB, { id: 'conn-3' });
  queueA.sendsTo(serverA, { id: 'conn-4' });
  queueB.sendsTo(serverB, { id: 'conn-5' });

  scenario.addFailure(new ServerCrash(serverA, {
    triggerTime: 5,
    recoveryTime: 10,
  }));

  return scenario;
}

function main() {
  const result = createScenario().run({ snapshotInterval: 1 });
  printSummary('Metastable Retry Storm', result);
  return result;
}

if (import.meta.main) main();
