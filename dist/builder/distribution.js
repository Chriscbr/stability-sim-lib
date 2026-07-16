import { DistributionType } from "../types/configs.js";
/** Typed factories for probability distributions. */
export class Distribution {
    constructor() { }
    static uniform(props) {
        return Object.freeze({ type: DistributionType.UNIFORM, ...props });
    }
    static exponential(props) {
        return Object.freeze({ type: DistributionType.EXPONENTIAL, ...props });
    }
    static logNormal(props) {
        return Object.freeze({ type: DistributionType.LOG_NORMAL, ...props });
    }
}
//# sourceMappingURL=distribution.js.map