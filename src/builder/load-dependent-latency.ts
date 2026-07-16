import { LoadDependentLatencyMode } from '../types/configs.ts';
import type {
  LoadDependentLatency as LoadDependentLatencyConfig,
} from '../types/configs.ts';

export type LinearLoadDependentLatency = Extract<
  LoadDependentLatencyConfig,
  { mode: LoadDependentLatencyMode.LINEAR }
>;
export type PolynomialLoadDependentLatency = Extract<
  LoadDependentLatencyConfig,
  { mode: LoadDependentLatencyMode.POLYNOMIAL }
>;
export type ExponentialLoadDependentLatency = Extract<
  LoadDependentLatencyConfig,
  { mode: LoadDependentLatencyMode.EXPONENTIAL }
>;

export type LinearLoadDependentLatencyProps = Omit<LinearLoadDependentLatency, 'mode'>;
export type PolynomialLoadDependentLatencyProps = Omit<
  PolynomialLoadDependentLatency,
  'mode'
>;
export type ExponentialLoadDependentLatencyProps = Omit<
  ExponentialLoadDependentLatency,
  'mode'
>;

/** Typed factories for utilization-based latency scaling. */
export class LoadDependentLatency {
  private constructor() {}

  static linear(props: LinearLoadDependentLatencyProps): LinearLoadDependentLatency {
    return Object.freeze({ mode: LoadDependentLatencyMode.LINEAR, ...props });
  }

  static polynomial(
    props: PolynomialLoadDependentLatencyProps,
  ): PolynomialLoadDependentLatency {
    return Object.freeze({ mode: LoadDependentLatencyMode.POLYNOMIAL, ...props });
  }

  static exponential(
    props: ExponentialLoadDependentLatencyProps,
  ): ExponentialLoadDependentLatency {
    return Object.freeze({ mode: LoadDependentLatencyMode.EXPONENTIAL, ...props });
  }
}
