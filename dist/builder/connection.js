/** A directed link between two component objects in a Scenario. */
export class Connection {
    id;
    source;
    target;
    /** @internal Connections are normally created by sendsTo() or routesTo(). */
    constructor(id, source, target) {
        if (typeof id !== 'string' || id.trim().length === 0) {
            throw new TypeError('Connection id must be a non-empty string');
        }
        this.id = id;
        this.source = source;
        this.target = target;
    }
}
//# sourceMappingURL=connection.js.map