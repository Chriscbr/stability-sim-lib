import { RetryStrategyType } from '../types/configs.ts';
import type { RetryStrategy } from '../types/configs.ts';

export type NoRetry = Extract<RetryStrategy, { type: RetryStrategyType.NONE }>;
export type FixedNRetry = Extract<RetryStrategy, { type: RetryStrategyType.FIXED_N }>;
export type TokenBucketRetry = Extract<RetryStrategy, { type: RetryStrategyType.TOKEN_BUCKET }>;
export type CircuitBreakerRetry = Extract<RetryStrategy, { type: RetryStrategyType.CIRCUIT_BREAKER }>;

export type FixedNRetryProps = Omit<FixedNRetry, 'type'>;
export type TokenBucketRetryProps = Omit<TokenBucketRetry, 'type'>;
export type CircuitBreakerRetryProps = Omit<CircuitBreakerRetry, 'type'>;

/** Typed factories for client retry strategies. */
export class Retry {
  private constructor() {}

  static none(): NoRetry {
    return Object.freeze({ type: RetryStrategyType.NONE });
  }

  static fixedN(props: FixedNRetryProps): FixedNRetry {
    return Object.freeze({ type: RetryStrategyType.FIXED_N, ...props });
  }

  static tokenBucket(props: TokenBucketRetryProps): TokenBucketRetry {
    return Object.freeze({ type: RetryStrategyType.TOKEN_BUCKET, ...props });
  }

  static circuitBreaker(props: CircuitBreakerRetryProps): CircuitBreakerRetry {
    return Object.freeze({ type: RetryStrategyType.CIRCUIT_BREAKER, ...props });
  }
}
