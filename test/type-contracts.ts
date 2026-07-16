import {
  Cache,
  CacheEvictionPolicy,
  CacheFlush,
  Client,
  Distribution,
  LoadDependentLatency,
  LoadBalancer,
  LoadBalancerStrategy,
  Queue,
  QueueOrdering,
  Retry,
  Scenario,
  Server,
  Simulation,
  ThrottleMode,
  Traffic,
} from 'stability-sim-lib';
import type { ScenarioJSON, TrafficPattern } from 'stability-sim-lib';

const client = new Client('client', {
  trafficPattern: Traffic.burst({ count: 1, atTime: 0 }),
  retryStrategy: Retry.none(),
});
const server = new Server('server', {
  serviceTimeDistribution: Distribution.uniform({ min: 0, max: 1 }),
  concurrencyLimit: 1,
});
const cache = new Cache('cache', { hitRate: 0.5 });
const enumCache = new Cache('enum-cache', {
  hitRate: 0.5,
  evictionPolicy: CacheEvictionPolicy.LRU,
});
const balancer = new LoadBalancer('balancer', {
  strategy: LoadBalancerStrategy.ROUND_ROBIN,
});
const queue = new Queue('queue', { ordering: QueueOrdering.FIFO });
void [enumCache, balancer, queue];

client.sendsTo(server);

// @ts-expect-error Servers are terminal and have no relationship method.
server.sendsTo(cache);

// @ts-expect-error Clients cannot be connection targets.
cache.sendsTo(client);

// @ts-expect-error Cache flushes can only target Cache objects.
new CacheFlush(server, { triggerTime: 1 });

declare const rawDocument: ScenarioJSON;

// @ts-expect-error Raw documents must be explicitly converted with Scenario.fromJSON().
new Simulation(rawDocument);

const scenario = Scenario.fromJSON(rawDocument);
scenario.run();

// @ts-expect-error Open-loop traffic requires a mean arrival rate.
Traffic.openLoop({});

// @ts-expect-error Fixed-count retries require a numeric retry count.
Retry.fixedN({ maxRetries: '2' });

const distribution: Distribution = Distribution.logNormal({ mu: 0, sigma: 1 });
const scaling: LoadDependentLatency = LoadDependentLatency.polynomial({
  factor: 2,
  exponent: 3,
});
const throttle: ThrottleMode = ThrottleMode.rps({ maxRps: 10, ewmaHalfLife: 1 });
void [distribution, scaling, throttle];

// @ts-expect-error Log-normal distributions require sigma.
Distribution.logNormal({ mu: 0 });

// @ts-expect-error Exponential scaling does not accept a polynomial exponent.
LoadDependentLatency.exponential({ factor: 2, exponent: 3 });

// @ts-expect-error RPS throttling requires its EWMA half-life.
ThrottleMode.rps({ maxRps: 10 });

// @ts-expect-error Public builder props require enum members instead of string literals.
new LoadBalancer('string-strategy', { strategy: 'round-robin' });

// @ts-expect-error Public builder props require enum members instead of string literals.
new Cache('string-eviction', { hitRate: 0.5, evictionPolicy: 'lru' });

// @ts-expect-error Public builder props require enum members instead of string literals.
new Queue('string-ordering', { ordering: 'fifo' });

// @ts-expect-error Discriminants also require their exported enum members.
const stringTraffic: TrafficPattern = { type: 'burst', count: 1, atTime: 0 };
void stringTraffic;
