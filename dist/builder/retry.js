import { RetryStrategyType } from "../types/configs.js";
/** Typed factories for client retry strategies. */
export class Retry {
    constructor() { }
    static none() {
        return Object.freeze({ type: RetryStrategyType.NONE });
    }
    static fixedN(props) {
        return Object.freeze({ type: RetryStrategyType.FIXED_N, ...props });
    }
    static tokenBucket(props) {
        return Object.freeze({ type: RetryStrategyType.TOKEN_BUCKET, ...props });
    }
    static circuitBreaker(props) {
        return Object.freeze({ type: RetryStrategyType.CIRCUIT_BREAKER, ...props });
    }
}
//# sourceMappingURL=retry.js.map