import { ThrottleModeType } from '../types/configs.ts';
import type { ThrottleMode as ThrottleModeConfig } from '../types/configs.ts';
export type DisabledThrottleMode = Extract<ThrottleModeConfig, {
    type: ThrottleModeType.DISABLED;
}>;
export type ConcurrencyThrottleMode = Extract<ThrottleModeConfig, {
    type: ThrottleModeType.CONCURRENCY;
}>;
export type RpsThrottleMode = Extract<ThrottleModeConfig, {
    type: ThrottleModeType.RPS;
}>;
export type ConcurrencyThrottleModeProps = Omit<ConcurrencyThrottleMode, 'type'>;
export type RpsThrottleModeProps = Omit<RpsThrottleMode, 'type'>;
/** Typed factories for throttle operating modes. */
export declare class ThrottleMode {
    private constructor();
    static disabled(): DisabledThrottleMode;
    static concurrency(props: ConcurrencyThrottleModeProps): ConcurrencyThrottleMode;
    static rps(props: RpsThrottleModeProps): RpsThrottleMode;
}
//# sourceMappingURL=throttle-mode.d.ts.map