import { DistributionType } from '../types/configs.ts';
import type { Distribution as DistributionConfig } from '../types/configs.ts';
export type UniformDistribution = Extract<DistributionConfig, {
    type: DistributionType.UNIFORM;
}>;
export type ExponentialDistribution = Extract<DistributionConfig, {
    type: DistributionType.EXPONENTIAL;
}>;
export type LogNormalDistribution = Extract<DistributionConfig, {
    type: DistributionType.LOG_NORMAL;
}>;
export type UniformDistributionProps = Omit<UniformDistribution, 'type'>;
export type ExponentialDistributionProps = Omit<ExponentialDistribution, 'type'>;
export type LogNormalDistributionProps = Omit<LogNormalDistribution, 'type'>;
/** Typed factories for probability distributions. */
export declare class Distribution {
    private constructor();
    static uniform(props: UniformDistributionProps): UniformDistribution;
    static exponential(props: ExponentialDistributionProps): ExponentialDistribution;
    static logNormal(props: LogNormalDistributionProps): LogNormalDistribution;
}
//# sourceMappingURL=distribution.d.ts.map