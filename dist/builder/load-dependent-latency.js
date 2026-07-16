import { LoadDependentLatencyMode } from "../types/configs.js";
/** Typed factories for utilization-based latency scaling. */
export class LoadDependentLatency {
    constructor() { }
    static linear(props) {
        return Object.freeze({ mode: LoadDependentLatencyMode.LINEAR, ...props });
    }
    static polynomial(props) {
        return Object.freeze({ mode: LoadDependentLatencyMode.POLYNOMIAL, ...props });
    }
    static exponential(props) {
        return Object.freeze({ mode: LoadDependentLatencyMode.EXPONENTIAL, ...props });
    }
}
//# sourceMappingURL=load-dependent-latency.js.map