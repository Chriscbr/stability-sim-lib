import assert from 'node:assert/strict';
import test from 'node:test';

import { EXAMPLES } from '../examples/index.ts';
import { SimulationStatus } from '../src/index.ts';

test('every example synthesizes, validates, and runs to completion', async (context) => {
  for (const createExampleScenario of EXAMPLES) {
    await context.test(() => {
      const scenario = createExampleScenario();
      assert.deepEqual(scenario.validate(), []);
      assert.equal(scenario.toJSON().endTime, 60);
      assert.equal(scenario.run({ snapshotInterval: 0 }).status, SimulationStatus.COMPLETED);
    });
  }
});
