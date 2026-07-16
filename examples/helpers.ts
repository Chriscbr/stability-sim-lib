import type { SimulationResult } from 'stability-sim-lib';

export function printSummary(title: string, result: SimulationResult): void {
  const { finalSnapshot } = result;
  console.log(`\n${title}`);
  console.log('-'.repeat(title.length));
  console.log(`status:      ${result.status}`);
  console.log(`sim time:    ${result.simTime.toFixed(3)}s`);
  console.log(`events:      ${result.eventsProcessed}`);
  console.log(`completed:   ${finalSnapshot.completedCount}`);
  console.log(`failed:      ${finalSnapshot.failedCount}`);
  console.log(`latency p50: ${formatMilliseconds(finalSnapshot.latencyPercentiles.p50)}`);
  console.log(`latency p95: ${formatMilliseconds(finalSnapshot.latencyPercentiles.p95)}`);
  console.log(`latency p99: ${formatMilliseconds(finalSnapshot.latencyPercentiles.p99)}`);
}

export function formatMilliseconds(seconds: number): string {
  return `${(seconds * 1_000).toFixed(1)}ms`;
}
