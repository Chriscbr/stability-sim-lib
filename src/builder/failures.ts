import { FailureType } from '../types/failures.ts';
import type { FailureScenario } from '../types/failures.ts';
import type { Connection } from './connection.ts';
import type {
  Cache,
  Database,
  LoadBalancer,
  Server,
} from './components.ts';

export abstract class Failure<TType extends FailureScenario['type']> {
  readonly type: TType;

  protected constructor(type: TType) {
    this.type = type;
  }

  abstract toJSON(): FailureScenario;
}

export interface ServerCrashProps {
  triggerTime: number;
  recoveryTime: number;
}

export class ServerCrash extends Failure<FailureType.SERVER_CRASH> {
  readonly target: Server | Database;
  readonly props: Readonly<ServerCrashProps>;

  constructor(target: Server | Database, props: ServerCrashProps) {
    super(FailureType.SERVER_CRASH);
    assertTime(props.triggerTime, 'triggerTime');
    assertTime(props.recoveryTime, 'recoveryTime');
    if (props.recoveryTime < props.triggerTime) {
      throw new RangeError('recoveryTime must be greater than or equal to triggerTime');
    }
    this.target = target;
    this.props = Object.freeze({ ...props });
  }

  toJSON(): FailureScenario {
    return { type: this.type, targetId: this.target.id, ...this.props };
  }
}

export interface LatencySpikeProps {
  triggerTime: number;
  duration: number;
  factor: number;
}

export class LatencySpike extends Failure<FailureType.LATENCY_SPIKE> {
  readonly target: Server | Database;
  readonly props: Readonly<LatencySpikeProps>;

  constructor(target: Server | Database, props: LatencySpikeProps) {
    super(FailureType.LATENCY_SPIKE);
    assertTimedDuration(props);
    assertNonNegative(props.factor, 'factor');
    this.target = target;
    this.props = Object.freeze({ ...props });
  }

  toJSON(): FailureScenario {
    return { type: this.type, targetId: this.target.id, ...this.props };
  }
}

export interface CpuReductionProps {
  triggerTime: number;
  duration: number;
  reductionPercent: number;
}

export class CpuReduction extends Failure<FailureType.CPU_REDUCTION> {
  readonly target: Server;
  readonly props: Readonly<CpuReductionProps>;

  constructor(target: Server, props: CpuReductionProps) {
    super(FailureType.CPU_REDUCTION);
    assertTimedDuration(props);
    assertProbabilityPercent(props.reductionPercent, 'reductionPercent');
    this.target = target;
    this.props = Object.freeze({ ...props });
  }

  toJSON(): FailureScenario {
    return { type: this.type, targetId: this.target.id, ...this.props };
  }
}

export interface NetworkPartitionProps {
  triggerTime: number;
  duration: number;
}

export class NetworkPartition extends Failure<FailureType.NETWORK_PARTITION> {
  readonly connection: Connection;
  readonly props: Readonly<NetworkPartitionProps>;

  constructor(connection: Connection, props: NetworkPartitionProps) {
    super(FailureType.NETWORK_PARTITION);
    assertTimedDuration(props);
    this.connection = connection;
    this.props = Object.freeze({ ...props });
  }

  toJSON(): FailureScenario {
    return { type: this.type, connectionId: this.connection.id, ...this.props };
  }
}

export interface CacheFlushProps {
  triggerTime: number;
}

export class CacheFlush extends Failure<FailureType.CACHE_FLUSH> {
  readonly target: Cache;
  readonly props: Readonly<CacheFlushProps>;

  constructor(target: Cache, props: CacheFlushProps) {
    super(FailureType.CACHE_FLUSH);
    assertTime(props.triggerTime, 'triggerTime');
    this.target = target;
    this.props = Object.freeze({ ...props });
  }

  toJSON(): FailureScenario {
    return { type: this.type, targetId: this.target.id, ...this.props };
  }
}

export interface RandomErrorProps {
  triggerTime: number;
  duration: number;
  errorRate: number;
}

export class RandomError extends Failure<FailureType.RANDOM_ERROR> {
  readonly target: Server | LoadBalancer;
  readonly props: Readonly<RandomErrorProps>;

  constructor(target: Server | LoadBalancer, props: RandomErrorProps) {
    super(FailureType.RANDOM_ERROR);
    assertTimedDuration(props);
    assertFraction(props.errorRate, 'errorRate');
    this.target = target;
    this.props = Object.freeze({ ...props });
  }

  toJSON(): FailureScenario {
    return { type: this.type, targetId: this.target.id, ...this.props };
  }
}

export type AnyFailure =
  | ServerCrash
  | LatencySpike
  | CpuReduction
  | NetworkPartition
  | CacheFlush
  | RandomError;

function assertTimedDuration(props: { triggerTime: number; duration: number }): void {
  assertTime(props.triggerTime, 'triggerTime');
  assertNonNegative(props.duration, 'duration');
}

function assertTime(value: number, name: string): void {
  assertNonNegative(value, name);
}

function assertNonNegative(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite number greater than or equal to 0`);
  }
}

function assertFraction(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${name} must be between 0 and 1`);
  }
}

function assertProbabilityPercent(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new RangeError(`${name} must be between 0 and 100`);
  }
}
