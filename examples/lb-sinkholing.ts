import {
  Client,
  Distribution,
  LoadBalancer,
  LoadBalancerStrategy,
  Retry,
  Scenario,
  Server,
  ServerCrash,
  Traffic,
} from 'stability-sim-lib';
import { printSummary } from './helpers.ts';

/**
 * Load Balancer Sinkholing
 *
 * A crashed server rejects instantly, appearing "least loaded" to the load balancer.
 * Least-connections routing funnels traffic into the failed server, starving healthy ones.
 */
export function createScenario(): Scenario {
  const scenario = new Scenario({
    name: 'Load Balancer Sinkholing',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 314_159,
  });

  const client = scenario.add(new Client('client-1', {
    trafficPattern: Traffic.openLoop({ meanArrivalRate: 150 }),
    retryStrategy: Retry.tokenBucket({
      capacity: 10,
      depositAmount: 1,
    }),
    timeout: 2,
  }));
  const loadBalancer = scenario.add(new LoadBalancer('lb-1', {
    strategy: LoadBalancerStrategy.LEAST_CONNECTIONS,
  }));
  const serverA = scenario.add(new Server('srv-a', {
    serviceTimeDistribution: Distribution.exponential({ mean: 0.05 }),
    concurrencyLimit: 20,
  }));
  const serverB = scenario.add(new Server('srv-b', {
    serviceTimeDistribution: Distribution.exponential({ mean: 0.05 }),
    concurrencyLimit: 20,
  }));
  const serverC = scenario.add(new Server('srv-c', {
    serviceTimeDistribution: Distribution.exponential({ mean: 0.05 }),
    concurrencyLimit: 20,
  }));

  client.sendsTo(loadBalancer, { id: 'conn-1' });
  loadBalancer.routesTo(serverA, { id: 'conn-2' });
  loadBalancer.routesTo(serverB, { id: 'conn-3' });
  loadBalancer.routesTo(serverC, { id: 'conn-4' });

  scenario.addFailure(new ServerCrash(serverA, {
    triggerTime: 8,
    recoveryTime: 18,
  }));

  return scenario;
}

function main() {
  const result = createScenario().run({ snapshotInterval: 1 });
  printSummary('Load Balancer Sinkholing', result);
  return result;
}

if (import.meta.main) main();
