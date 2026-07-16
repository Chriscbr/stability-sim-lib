import type { ConnectableComponent, TargetComponent } from './components.ts';
/** A directed link between two component objects in a Scenario. */
export declare class Connection<TSource extends ConnectableComponent = ConnectableComponent, TTarget extends TargetComponent = TargetComponent> {
    readonly id: string;
    readonly source: TSource;
    readonly target: TTarget;
    /** @internal Connections are normally created by sendsTo() or routesTo(). */
    constructor(id: string, source: TSource, target: TTarget);
}
export interface ConnectionOptions {
    id?: string;
}
//# sourceMappingURL=connection.d.ts.map