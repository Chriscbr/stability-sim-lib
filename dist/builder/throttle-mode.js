import { ThrottleModeType } from "../types/configs.js";
/** Typed factories for throttle operating modes. */
export class ThrottleMode {
    constructor() { }
    static disabled() {
        return Object.freeze({ type: ThrottleModeType.DISABLED });
    }
    static concurrency(props) {
        return Object.freeze({ type: ThrottleModeType.CONCURRENCY, ...props });
    }
    static rps(props) {
        return Object.freeze({ type: ThrottleModeType.RPS, ...props });
    }
}
//# sourceMappingURL=throttle-mode.js.map