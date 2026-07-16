import { Scenario } from 'stability-sim-lib';
import { printSummary } from './helpers.ts';

/**
 * Low-level JSON API
 *
 * Loads an ID-based scenario document through the explicit Scenario.fromJSON() entry point.
 * Normal application code should prefer component objects and object-based relationships.
 */
export function createScenario(): Scenario {
  const document = {
    schemaVersion: 1,
    name: 'Scenario loaded from JSON',
    seed: 17,
    endTime: 3,
    metricsWindowSize: 1,
    components: [
      {
        id: 'client',
        type: 'client',
        config: {
          trafficPattern: { type: 'burst', count: 10, atTime: 0 },
          retryStrategy: { type: 'none' },
          targetComponentId: 'server',
          timeout: 1,
        },
      },
      {
        id: 'server',
        type: 'server',
        config: {
          serviceTimeDistribution: {
            type: 'uniform',
            min: 0.02,
            max: 0.04,
          },
          concurrencyLimit: 10,
        },
      },
    ],
    connections: [
      { id: 'client-to-server', sourceId: 'client', targetId: 'server' },
    ],
    failureScenarios: [],
  };

  return Scenario.fromJSON(document);
}

function main() {
  const result = createScenario().run({ snapshotInterval: 1 });
  printSummary('Low-level Scenario.fromJSON()', result);
  return result;
}

if (import.meta.main) main();
