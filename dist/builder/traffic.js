import { TrafficPatternType } from "../types/configs.js";
/** Typed factories for client traffic patterns. */
export class Traffic {
    constructor() { }
    static openLoop(props) {
        return Object.freeze({ type: TrafficPatternType.OPEN_LOOP, ...props });
    }
    static closedLoop(props) {
        return Object.freeze({ type: TrafficPatternType.CLOSED_LOOP, ...props });
    }
    static ramping(props) {
        return Object.freeze({ type: TrafficPatternType.RAMPING, ...props });
    }
    static burst(props) {
        return Object.freeze({ type: TrafficPatternType.BURST, ...props });
    }
}
//# sourceMappingURL=traffic.js.map