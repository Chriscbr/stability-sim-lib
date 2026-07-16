/** Kinds of simulation events */
export var EventKind;
(function (EventKind) {
    EventKind["ARRIVAL"] = "arrival";
    EventKind["DEPARTURE"] = "departure";
    EventKind["FAILURE_INJECT"] = "failure-inject";
    EventKind["FAILURE_RECOVER"] = "failure-recover";
    EventKind["TIMEOUT"] = "timeout";
})(EventKind || (EventKind = {}));
//# sourceMappingURL=events.js.map