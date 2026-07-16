import { RetryStrategyType } from '../types/configs.ts';
import type { RetryStrategy } from '../types/configs.ts';
export type NoRetry = Extract<RetryStrategy, {
    type: RetryStrategyType.NONE;
}>;
export type FixedNRetry = Extract<RetryStrategy, {
    type: RetryStrategyType.FIXED_N;
}>;
export type TokenBucketRetry = Extract<RetryStrategy, {
    type: RetryStrategyType.TOKEN_BUCKET;
}>;
export type CircuitBreakerRetry = Extract<RetryStrategy, {
    type: RetryStrategyType.CIRCUIT_BREAKER;
}>;
export type FixedNRetryProps = Omit<FixedNRetry, 'type'>;
export type TokenBucketRetryProps = Omit<TokenBucketRetry, 'type'>;
export type CircuitBreakerRetryProps = Omit<CircuitBreakerRetry, 'type'>;
/** Typed factories for client retry strategies. */
export declare class Retry {
    private constructor();
    static none(): NoRetry;
    static fixedN(props: FixedNRetryProps): FixedNRetry;
    static tokenBucket(props: TokenBucketRetryProps): TokenBucketRetry;
    static circuitBreaker(props: CircuitBreakerRetryProps): CircuitBreakerRetry;
}
//# sourceMappingURL=retry.d.ts.map