import type {
  ConnectableComponent,
  TargetComponent,
} from './components.ts';

/** A directed link between two component objects in a Scenario. */
export class Connection<
  TSource extends ConnectableComponent = ConnectableComponent,
  TTarget extends TargetComponent = TargetComponent,
> {
  readonly id: string;
  readonly source: TSource;
  readonly target: TTarget;

  /** @internal Connections are normally created by sendsTo() or routesTo(). */
  constructor(id: string, source: TSource, target: TTarget) {
    if (typeof id !== 'string' || id.trim().length === 0) {
      throw new TypeError('Connection id must be a non-empty string');
    }
    this.id = id;
    this.source = source;
    this.target = target;
  }
}

export interface ConnectionOptions {
  id?: string;
}
