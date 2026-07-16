export var FailureType;
(function (FailureType) {
    FailureType["SERVER_CRASH"] = "server-crash";
    FailureType["LATENCY_SPIKE"] = "latency-spike";
    FailureType["CPU_REDUCTION"] = "cpu-reduction";
    FailureType["NETWORK_PARTITION"] = "network-partition";
    FailureType["CACHE_FLUSH"] = "cache-flush";
    FailureType["RANDOM_ERROR"] = "random-error";
})(FailureType || (FailureType = {}));
//# sourceMappingURL=failures.js.map