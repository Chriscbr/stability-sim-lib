import { ComponentType } from "../types/components.js";
import { Connection } from "./connection.js";
/** Base class for objects that represent components in a Scenario. */
export class Component {
    id;
    type;
    props;
    #outgoingConnections = [];
    constructor(id, type, props) {
        if (typeof id !== 'string' || id.trim().length === 0) {
            throw new TypeError('Component id must be a non-empty string');
        }
        this.id = id;
        this.type = type;
        this.props = Object.freeze({ ...props });
    }
    /** @internal Return a defensive copy of this component's outgoing connections. */
    getDeclaredConnections() {
        return [...this.#outgoingConnections];
    }
    /** @internal Register a connection created by a construct relationship method. */
    declareConnection(connection) {
        this.#outgoingConnections.push(connection);
    }
}
export class Client extends Component {
    constructor(id, props) {
        super(id, ComponentType.CLIENT, props);
    }
    toConfig(downstreamId) {
        if (!downstreamId)
            throw new Error(`Client "${this.id}" requires one downstream connection`);
        return { type: ComponentType.CLIENT, ...this.props, targetComponentId: downstreamId };
    }
    sendsTo(target, options) {
        return declareConnection(this, target, options, true);
    }
}
export class Server extends Component {
    constructor(id, props) {
        super(id, ComponentType.SERVER, props);
    }
    toConfig() {
        return { type: ComponentType.SERVER, ...this.props };
    }
}
export class Database extends Component {
    constructor(id, props) {
        super(id, ComponentType.DATABASE, props);
    }
    toConfig() {
        return { type: ComponentType.DATABASE, ...this.props };
    }
}
export class Cache extends Component {
    constructor(id, props) {
        super(id, ComponentType.CACHE, props);
    }
    toConfig(downstreamId) {
        if (!downstreamId)
            throw new Error(`Cache "${this.id}" requires one downstream connection`);
        return { type: ComponentType.CACHE, ...this.props, downstreamComponentId: downstreamId };
    }
    sendsTo(target, options) {
        return declareConnection(this, target, options, true);
    }
}
export class LoadBalancer extends Component {
    constructor(id, props) {
        super(id, ComponentType.LOAD_BALANCER, props);
    }
    toConfig() {
        return { type: ComponentType.LOAD_BALANCER, ...this.props };
    }
    routesTo(target, options) {
        return declareConnection(this, target, options, false);
    }
}
export class Queue extends Component {
    constructor(id, props = {}) {
        super(id, ComponentType.QUEUE, props);
    }
    toConfig() {
        return { type: ComponentType.QUEUE, ...this.props };
    }
    sendsTo(target, options) {
        return declareConnection(this, target, options, true);
    }
}
export class Throttle extends Component {
    constructor(id, props) {
        super(id, ComponentType.THROTTLE, props);
    }
    toConfig() {
        return { type: ComponentType.THROTTLE, ...this.props };
    }
    sendsTo(target, options) {
        return declareConnection(this, target, options, true);
    }
}
export function isConnectableComponent(component) {
    return component.type !== ComponentType.SERVER && component.type !== ComponentType.DATABASE;
}
export function isTargetComponent(component) {
    return component.type !== ComponentType.CLIENT;
}
/** @internal Return connections declared by a construct relationship method. */
export function getDeclaredConnections(component) {
    return component.getDeclaredConnections();
}
/** @internal Restore a validated low-level connection through the typed object model. */
export function connectDeclaredComponents(source, target, options) {
    return declareConnection(source, target, options, source.type !== ComponentType.LOAD_BALANCER);
}
function declareConnection(source, target, options, singleDownstream) {
    if (source === target)
        throw new Error('A component cannot connect to itself');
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
//# sourceMappingURL=components.js.map