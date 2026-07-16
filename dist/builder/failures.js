import { FailureType } from "../types/failures.js";
export class Failure {
    type;
    constructor(type) {
        this.type = type;
    }
}
export class ServerCrash extends Failure {
    target;
    props;
    constructor(target, props) {
        super(FailureType.SERVER_CRASH);
        assertTime(props.triggerTime, 'triggerTime');
        assertTime(props.recoveryTime, 'recoveryTime');
        if (props.recoveryTime < props.triggerTime) {
            throw new RangeError('recoveryTime must be greater than or equal to triggerTime');
        }
        this.target = target;
        this.props = Object.freeze({ ...props });
    }
    toJSON() {
        return { type: this.type, targetId: this.target.id, ...this.props };
    }
}
export class LatencySpike extends Failure {
    target;
    props;
    constructor(target, props) {
        super(FailureType.LATENCY_SPIKE);
        assertTimedDuration(props);
        assertNonNegative(props.factor, 'factor');
        this.target = target;
        this.props = Object.freeze({ ...props });
    }
    toJSON() {
        return { type: this.type, targetId: this.target.id, ...this.props };
    }
}
export class CpuReduction extends Failure {
    target;
    props;
    constructor(target, props) {
        super(FailureType.CPU_REDUCTION);
        assertTimedDuration(props);
        assertProbabilityPercent(props.reductionPercent, 'reductionPercent');
        this.target = target;
        this.props = Object.freeze({ ...props });
    }
    toJSON() {
        return { type: this.type, targetId: this.target.id, ...this.props };
    }
}
export class NetworkPartition extends Failure {
    connection;
    props;
    constructor(connection, props) {
        super(FailureType.NETWORK_PARTITION);
        assertTimedDuration(props);
        this.connection = connection;
        this.props = Object.freeze({ ...props });
    }
    toJSON() {
        return { type: this.type, connectionId: this.connection.id, ...this.props };
    }
}
export class CacheFlush extends Failure {
    target;
    props;
    constructor(target, props) {
        super(FailureType.CACHE_FLUSH);
        assertTime(props.triggerTime, 'triggerTime');
        this.target = target;
        this.props = Object.freeze({ ...props });
    }
    toJSON() {
        return { type: this.type, targetId: this.target.id, ...this.props };
    }
}
export class RandomError extends Failure {
    target;
    props;
    constructor(target, props) {
        super(FailureType.RANDOM_ERROR);
        assertTimedDuration(props);
        assertFraction(props.errorRate, 'errorRate');
        this.target = target;
        this.props = Object.freeze({ ...props });
    }
    toJSON() {
        return { type: this.type, targetId: this.target.id, ...this.props };
    }
}
function assertTimedDuration(props) {
    assertTime(props.triggerTime, 'triggerTime');
    assertNonNegative(props.duration, 'duration');
}
function assertTime(value, name) {
    assertNonNegative(value, name);
}
function assertNonNegative(value, name) {
    if (!Number.isFinite(value) || value < 0) {
        throw new RangeError(`${name} must be a finite number greater than or equal to 0`);
    }
}
function assertFraction(value, name) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
        throw new RangeError(`${name} must be between 0 and 1`);
    }
}
function assertProbabilityPercent(value, name) {
    if (!Number.isFinite(value) || value < 0 || value > 100) {
        throw new RangeError(`${name} must be between 0 and 100`);
    }
}
//# sourceMappingURL=failures.js.map