import { ComponentType } from '../types/components.ts';
import type { ComponentConfig } from '../types/components.ts';
import type {
  CacheConfig,
  ClientConfig,
  DatabaseConfig,
  LoadBalancerConfig,
  QueueConfig,
  ServerConfig,
  ThrottleConfig,
} from '../types/configs.ts';
import { Connection } from './connection.ts';
import type { ConnectionOptions } from './connection.ts';

export type ClientProps = Omit<ClientConfig, 'targetComponentId'>;
export type CacheProps = Omit<CacheConfig, 'downstreamComponentId'>;
export type ServerProps = ServerConfig;
export type DatabaseProps = DatabaseConfig;
export type QueueProps = QueueConfig;
export type LoadBalancerProps = LoadBalancerConfig;
export type ThrottleProps = ThrottleConfig;

/** Base class for objects that represent components in a Scenario. */
export abstract class Component<
  TType extends ComponentType,
  TProps extends object,
> {
  readonly id: string;
  readonly type: TType;
  readonly props: Readonly<TProps>;
  readonly #outgoingConnections: Connection[] = [];

  protected constructor(id: string, type: TType, props: TProps) {
    if (typeof id !== 'string' || id.trim().length === 0) {
      throw new TypeError('Component id must be a non-empty string');
    }
    this.id = id;
    this.type = type;
    this.props = Object.freeze({ ...props });
  }

  /** @internal Used by Scenario synthesis after connections are resolved. */
  abstract toConfig(downstreamId?: string): ComponentConfig;

  /** @internal Return a defensive copy of this component's outgoing connections. */
  getDeclaredConnections(): readonly Connection[] {
    return [...this.#outgoingConnections];
  }

  /** @internal Register a connection created by a construct relationship method. */
  declareConnection(connection: Connection): void {
    this.#outgoingConnections.push(connection);
  }
}

export class Client extends Component<ComponentType.CLIENT, ClientProps> {
  constructor(id: string, props: ClientProps) {
    super(id, ComponentType.CLIENT, props);
  }

  toConfig(downstreamId?: string): ComponentConfig {
    if (!downstreamId) throw new Error(`Client "${this.id}" requires one downstream connection`);
    return { type: ComponentType.CLIENT, ...this.props, targetComponentId: downstreamId };
  }

  sendsTo<TTarget extends TargetComponent>(
    target: TTarget,
    options?: ConnectionOptions,
  ): Connection<this, TTarget> {
    return declareConnection(this, target, options, true);
  }
}

export class Server extends Component<ComponentType.SERVER, ServerProps> {
  constructor(id: string, props: ServerProps) {
    super(id, ComponentType.SERVER, props);
  }

  toConfig(): ComponentConfig {
    return { type: ComponentType.SERVER, ...this.props };
  }
}

export class Database extends Component<ComponentType.DATABASE, DatabaseProps> {
  constructor(id: string, props: DatabaseProps) {
    super(id, ComponentType.DATABASE, props);
  }

  toConfig(): ComponentConfig {
    return { type: ComponentType.DATABASE, ...this.props };
  }
}

export class Cache extends Component<ComponentType.CACHE, CacheProps> {
  constructor(id: string, props: CacheProps) {
    super(id, ComponentType.CACHE, props);
  }

  toConfig(downstreamId?: string): ComponentConfig {
    if (!downstreamId) throw new Error(`Cache "${this.id}" requires one downstream connection`);
    return { type: ComponentType.CACHE, ...this.props, downstreamComponentId: downstreamId };
  }

  sendsTo<TTarget extends TargetComponent>(
    target: TTarget,
    options?: ConnectionOptions,
  ): Connection<this, TTarget> {
    return declareConnection(this, target, options, true);
  }
}

export class LoadBalancer extends Component<ComponentType.LOAD_BALANCER, LoadBalancerProps> {
  constructor(id: string, props: LoadBalancerProps) {
    super(id, ComponentType.LOAD_BALANCER, props);
  }

  toConfig(): ComponentConfig {
    return { type: ComponentType.LOAD_BALANCER, ...this.props };
  }

  routesTo<TTarget extends TargetComponent>(
    target: TTarget,
    options?: ConnectionOptions,
  ): Connection<this, TTarget> {
    return declareConnection(this, target, options, false);
  }
}

export class Queue extends Component<ComponentType.QUEUE, QueueProps> {
  constructor(id: string, props: QueueProps = {}) {
    super(id, ComponentType.QUEUE, props);
  }

  toConfig(): ComponentConfig {
    return { type: ComponentType.QUEUE, ...this.props };
  }

  sendsTo<TTarget extends TargetComponent>(
    target: TTarget,
    options?: ConnectionOptions,
  ): Connection<this, TTarget> {
    return declareConnection(this, target, options, true);
  }
}

export class Throttle extends Component<ComponentType.THROTTLE, ThrottleProps> {
  constructor(id: string, props: ThrottleProps) {
    super(id, ComponentType.THROTTLE, props);
  }

  toConfig(): ComponentConfig {
    return { type: ComponentType.THROTTLE, ...this.props };
  }

  sendsTo<TTarget extends TargetComponent>(
    target: TTarget,
    options?: ConnectionOptions,
  ): Connection<this, TTarget> {
    return declareConnection(this, target, options, true);
  }
}

export type AnyComponent =
  | Client
  | Server
  | Database
  | Cache
  | LoadBalancer
  | Queue
  | Throttle;

export type ConnectableComponent = Client | Cache | LoadBalancer | Queue | Throttle;
export type TargetComponent = Server | Database | Cache | LoadBalancer | Queue | Throttle;
export type TerminalComponent = Server | Database;

export function isConnectableComponent(component: AnyComponent): component is ConnectableComponent {
  return component.type !== ComponentType.SERVER && component.type !== ComponentType.DATABASE;
}

export function isTargetComponent(component: AnyComponent): component is TargetComponent {
  return component.type !== ComponentType.CLIENT;
}

/** @internal Return connections declared by a construct relationship method. */
export function getDeclaredConnections(component: AnyComponent): readonly Connection[] {
  return component.getDeclaredConnections();
}

/** @internal Restore a validated low-level connection through the typed object model. */
export function connectDeclaredComponents<
  TSource extends ConnectableComponent,
  TTarget extends TargetComponent,
>(
  source: TSource,
  target: TTarget,
  options?: ConnectionOptions,
): Connection<TSource, TTarget> {
  return declareConnection(source, target, options, source.type !== ComponentType.LOAD_BALANCER);
}

function declareConnection<
  TSource extends ConnectableComponent,
  TTarget extends TargetComponent,
>(
  source: TSource,
  target: TTarget,
  options: ConnectionOptions | undefined,
  singleDownstream: boolean,
): Connection<TSource, TTarget> {
  if ((source as AnyComponent) === target) throw new Error('A component cannot connect to itself');
  const existing = source.getDeclaredConnections();
  if (singleDownstream && existing.length > 0) {
    throw new Error(`${source.type} component "${source.id}" can only have one downstream target`);
  }
  if (existing.some((connection) => connection.target === target)) {
    throw new Error(`Connection ${source.id} -> ${target.id} already exists`);
  }

  const id = options?.id ?? `${source.id}-to-${target.id}`;
  const connection = new Connection(id, source, target);
  source.declareConnection(connection);
  return connection;
}
