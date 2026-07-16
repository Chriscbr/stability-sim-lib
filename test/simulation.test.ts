import assert from 'node:assert/strict';
import test from 'node:test';

import {
  Client,
  ComponentType,
  Distribution,
  NetworkPartition,
  Queue,
  Retry,
  Scenario,
  ScenarioValidationError,
  Server,
  ServerCrash,
  Simulation,
  SimulationStatus,
  Traffic,
  ValidationIssueCode,
} from '../src/index.ts';

function basicScenario(): Scenario {
  const scenario = new Scenario({ name: 'Basic', seed: 123, endTime: 2 });
  const client = scenario.add(new Client('client', {
    trafficPattern: Traffic.burst({ count: 6, atTime: 0 }),
    retryStrategy: Retry.none(),
    timeout: 1,
  }));
  const server = scenario.add(new Server('server', {
    serviceTimeDistribution: Distribution.uniform({ min: 0.01, max: 0.02 }),
    concurrencyLimit: 10,
  }));
  client.sendsTo(server);
  return scenario;
}

test('builds and runs a scenario using component objects', () => {
  const result = basicScenario().run({ snapshotInterval: 0 });

  assert.equal(result.status, SimulationStatus.COMPLETED);
  assert.equal(result.finalSnapshot.completedCount, 6);
  assert.equal(result.finalSnapshot.failedCount, 0);
  assert.equal(result.finalSnapshot.componentMetrics.server?.tpsProcessed, 6);
});

test('synthesizes object references into low-level IDs', () => {
  const document = basicScenario().toJSON();

  assert.deepEqual(document.connections, [{
    id: 'client-to-server',
    sourceId: 'client',
    targetId: 'server',
  }]);
  assert.equal(document.components[0]?.type, 'client');
  if (document.components[0]?.type === ComponentType.CLIENT) {
    assert.equal(document.components[0].config.targetComponentId, 'server');
  }
});

test('retains declared connections on their source components', () => {
  const scenario = new Scenario({ name: 'Pre-wired' });
  const client = new Client('client', {
    trafficPattern: Traffic.burst({ count: 1, atTime: 0 }),
    retryStrategy: Retry.none(),
  });
  const server = new Server('server', {
    serviceTimeDistribution: Distribution.uniform({ min: 0.01, max: 0.01 }),
    concurrencyLimit: 1,
  });
  const link = client.sendsTo(server);

  scenario.addAll(client, server);

  assert.deepEqual(scenario.connections, [link]);
  assert.notEqual(scenario.connections, scenario.connections);
});

test('is deterministic for a fixed seed', () => {
  assert.deepEqual(basicScenario().run(), basicScenario().run());
});

test('reset reproduces the same run', () => {
  const simulation = basicScenario().createSimulation();
  const first = simulation.run({ snapshotInterval: 0 });
  const second = simulation.reset().run({ snapshotInterval: 0 });

  assert.deepEqual(second, first);
});

test('round-trips through explicit JSON', () => {
  const original = basicScenario();
  const restored = Scenario.fromJSON(original.toJSON());

  assert.deepEqual(restored.toJSON(), original.toJSON());
  assert.deepEqual(restored.run(), original.run());
});

test('accepts the stability-sim saved document shape via fromJSON', () => {
  const lowLevel = basicScenario().toJSON();
  const saved = {
    schemaVersion: 1,
    architecture: {
      schemaVersion: 1,
      name: lowLevel.name,
      components: lowLevel.components.map((component) => ({
        ...component,
        label: component.id,
        position: { x: 0, y: 0 },
        config: { type: component.type, ...component.config },
      })),
      connections: lowLevel.connections,
    },
    simulationConfig: {
      schemaVersion: 1,
      name: lowLevel.name,
      seed: lowLevel.seed,
      endTime: lowLevel.endTime,
      metricsWindowSize: lowLevel.metricsWindowSize,
      failureScenarios: lowLevel.failureScenarios,
    },
  };

  assert.deepEqual(Scenario.fromJSON(saved).run(), basicScenario().run());
});

test('failure objects reference component objects', () => {
  const scenario = basicScenario();
  const server = scenario.components.find((component) => component.id === 'server');
  assert.ok(server instanceof Server);
  scenario.addFailure(new ServerCrash(server, {
    triggerTime: 0,
    recoveryTime: 0.5,
  }));

  const result = scenario.run({ snapshotInterval: 0 });
  assert.equal(result.finalSnapshot.completedCount, 0);
  assert.equal(result.finalSnapshot.failedCount, 6);
});

test('network partitions reference returned connection objects', () => {
  const scenario = new Scenario({ name: 'Partition', endTime: 2 });
  const client = scenario.add(new Client('client', {
    trafficPattern: Traffic.burst({ count: 1, atTime: 0.5 }),
    retryStrategy: Retry.none(),
    timeout: 0.5,
  }));
  const server = scenario.add(new Server('server', {
    serviceTimeDistribution: Distribution.uniform({ min: 0.01, max: 0.01 }),
    concurrencyLimit: 1,
  }));
  const link = client.sendsTo(server);
  scenario.addFailure(new NetworkPartition(link, { triggerTime: 0, duration: 1 }));

  const result = scenario.run({ snapshotInterval: 0 });
  assert.equal(result.finalSnapshot.failedCount, 1);
});

test('single-downstream constructs reject a second relationship immediately', () => {
  const client = new Client('client', {
    trafficPattern: Traffic.burst({ count: 1, atTime: 0 }),
    retryStrategy: Retry.none(),
  });
  const first = new Server('first', {
    serviceTimeDistribution: Distribution.uniform({ min: 0.01, max: 0.01 }),
    concurrencyLimit: 1,
  });
  const second = new Server('second', {
    serviceTimeDistribution: Distribution.uniform({ min: 0.01, max: 0.01 }),
    concurrencyLimit: 1,
  });

  client.sendsTo(first);
  assert.throws(() => client.sendsTo(second), /only have one downstream target/);
});

test('reports topology and semantic validation errors with paths', () => {
  const incomplete = new Scenario({ name: 'Incomplete' });
  incomplete.add(new Client('client', {
    trafficPattern: Traffic.openLoop({ meanArrivalRate: 1 }),
    retryStrategy: Retry.none(),
  }));

  assert.deepEqual(incomplete.validate(), [{
    code: ValidationIssueCode.INVALID_TOPOLOGY,
    path: '$.components[0]',
    message: 'client requires exactly one downstream connection',
  }]);
  assert.throws(() => incomplete.toJSON(), ScenarioValidationError);

  const semantic = new Scenario({ name: 'Semantic validation' });
  const semanticClient = semantic.add(new Client('client', {
    trafficPattern: Traffic.openLoop({ meanArrivalRate: 1 }),
    retryStrategy: Retry.none(),
  }));
  const semanticServer = semantic.add(new Server('server', {
    serviceTimeDistribution: Distribution.uniform({ min: 0.01, max: 0.02 }),
    concurrencyLimit: 0,
  }));
  semanticClient.sendsTo(semanticServer);
  assert.ok(semantic.validate().some((issue) => issue.path.endsWith('.concurrencyLimit')));

  const invalid = basicScenario().toJSON();
  const server = invalid.components.find((component) => component.type === ComponentType.SERVER);
  if (server?.type === ComponentType.SERVER) server.config.concurrencyLimit = 0;
  assert.throws(
    () => Scenario.fromJSON(invalid),
    (error: unknown) => error instanceof ScenarioValidationError &&
      error.issues.some((issue) => issue.path.endsWith('.concurrencyLimit')),
  );
});

test('rejects cyclic connection graphs', () => {
  const scenario = new Scenario({ name: 'Cycle' });
  const first = scenario.add(new Client('client', {
    trafficPattern: Traffic.burst({ count: 1, atTime: 0 }),
    retryStrategy: Retry.none(),
  }));
  const queueA = scenario.add(new Queue('a'));
  const queueB = scenario.add(new Queue('b'));
  first.sendsTo(queueA);
  queueA.sendsTo(queueB);
  queueB.sendsTo(queueA);

  assert.ok(scenario.validate().some((issue) => issue.message.includes('cycle')));
});

test('supports stepping, time series, callbacks, and JSON construction', () => {
  const scenario = basicScenario();
  const simulation = scenario.createSimulation();
  assert.equal(simulation.step(), false);

  const snapshots: number[] = [];
  const result = simulation.run({
    snapshotInterval: 0.005,
    onSnapshot: (snapshot) => snapshots.push(snapshot.simTime),
  });
  assert.ok(simulation.getTimeSeries('server', 'utilization').length > 0);
  assert.equal(snapshots.at(-1), result.finalSnapshot.simTime);
  assert.deepEqual(Simulation.fromJSON(scenario.toJSON()).run(), scenario.run());
});

test('is importable through the compiled package export map', async () => {
  const packageApi = await import('stability-sim-lib');

  assert.equal(typeof packageApi.Scenario, 'function');
  assert.equal(typeof packageApi.Client, 'function');
  assert.equal(typeof packageApi.Traffic, 'function');
  assert.equal(typeof packageApi.Retry, 'function');
  assert.equal(packageApi.ComponentType.CLIENT, 'client');
  assert.equal(packageApi.LoadBalancerStrategy.ROUND_ROBIN, 'round-robin');
  assert.equal(packageApi.SimulationStatus.COMPLETED, 'completed');
  assert.equal('runSimulation' in packageApi, false);
  assert.equal('createSimulation' in packageApi, false);
});
