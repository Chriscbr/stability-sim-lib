import { TrafficPatternType } from '../types/configs.ts';
import type { TrafficPattern } from '../types/configs.ts';

export type OpenLoopTraffic = Extract<TrafficPattern, { type: TrafficPatternType.OPEN_LOOP }>;
export type ClosedLoopTraffic = Extract<TrafficPattern, { type: TrafficPatternType.CLOSED_LOOP }>;
export type RampingTraffic = Extract<TrafficPattern, { type: TrafficPatternType.RAMPING }>;
export type BurstTraffic = Extract<TrafficPattern, { type: TrafficPatternType.BURST }>;

export type OpenLoopTrafficProps = Omit<OpenLoopTraffic, 'type'>;
export type ClosedLoopTrafficProps = Omit<ClosedLoopTraffic, 'type'>;
export type RampingTrafficProps = Omit<RampingTraffic, 'type'>;
export type BurstTrafficProps = Omit<BurstTraffic, 'type'>;

/** Typed factories for client traffic patterns. */
export class Traffic {
  private constructor() {}

  static openLoop(props: OpenLoopTrafficProps): OpenLoopTraffic {
    return Object.freeze({ type: TrafficPatternType.OPEN_LOOP, ...props });
  }

  static closedLoop(props: ClosedLoopTrafficProps): ClosedLoopTraffic {
    return Object.freeze({ type: TrafficPatternType.CLOSED_LOOP, ...props });
  }

  static ramping(props: RampingTrafficProps): RampingTraffic {
    return Object.freeze({ type: TrafficPatternType.RAMPING, ...props });
  }

  static burst(props: BurstTrafficProps): BurstTraffic {
    return Object.freeze({ type: TrafficPatternType.BURST, ...props });
  }
}
