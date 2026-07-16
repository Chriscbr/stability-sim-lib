import { createScenario as createCacheFlushScenario } from './cache-flush.ts';
import { createScenario as createCacheStampedeScenario } from './cache-stampede.ts';
import {
  createScenario as createConnectionPoolExhaustionScenario,
} from './connection-pool-exhaustion.ts';
import { createScenario as createGcDeathSpiralScenario } from './gc-death-spiral.ts';
import { createScenario as createGoodputCollapseScenario } from './goodput-collapse.ts';
import { createScenario as createLbSinkholingScenario } from './lb-sinkholing.ts';
import { createScenario as createMetastableRetryScenario } from './metastable-retry.ts';
import { createScenario as createTimeoutCascadeScenario } from './timeout-cascade.ts';

export const EXAMPLES = [
  createMetastableRetryScenario,
  createGcDeathSpiralScenario,
  createConnectionPoolExhaustionScenario,
  createCacheStampedeScenario,
  createCacheFlushScenario,
  createTimeoutCascadeScenario,
  createLbSinkholingScenario,
  createGoodputCollapseScenario,
] as const;
