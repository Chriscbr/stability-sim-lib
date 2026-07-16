export var TrafficPatternType;
(function (TrafficPatternType) {
    TrafficPatternType["OPEN_LOOP"] = "open-loop";
    TrafficPatternType["CLOSED_LOOP"] = "closed-loop";
    TrafficPatternType["RAMPING"] = "ramping";
    TrafficPatternType["BURST"] = "burst";
})(TrafficPatternType || (TrafficPatternType = {}));
export var RetryStrategyType;
(function (RetryStrategyType) {
    RetryStrategyType["NONE"] = "none";
    RetryStrategyType["FIXED_N"] = "fixed-n";
    RetryStrategyType["TOKEN_BUCKET"] = "token-bucket";
    RetryStrategyType["CIRCUIT_BREAKER"] = "circuit-breaker";
})(RetryStrategyType || (RetryStrategyType = {}));
export var DistributionType;
(function (DistributionType) {
    DistributionType["UNIFORM"] = "uniform";
    DistributionType["EXPONENTIAL"] = "exponential";
    DistributionType["LOG_NORMAL"] = "log-normal";
})(DistributionType || (DistributionType = {}));
export var LoadDependentLatencyMode;
(function (LoadDependentLatencyMode) {
    LoadDependentLatencyMode["LINEAR"] = "linear";
    LoadDependentLatencyMode["POLYNOMIAL"] = "polynomial";
    LoadDependentLatencyMode["EXPONENTIAL"] = "exponential";
})(LoadDependentLatencyMode || (LoadDependentLatencyMode = {}));
export var CacheEvictionPolicy;
(function (CacheEvictionPolicy) {
    CacheEvictionPolicy["FIFO"] = "fifo";
    CacheEvictionPolicy["LRU"] = "lru";
})(CacheEvictionPolicy || (CacheEvictionPolicy = {}));
export var LoadBalancerStrategy;
(function (LoadBalancerStrategy) {
    LoadBalancerStrategy["ROUND_ROBIN"] = "round-robin";
    LoadBalancerStrategy["RANDOM"] = "random";
    LoadBalancerStrategy["LEAST_CONNECTIONS"] = "least-connections";
})(LoadBalancerStrategy || (LoadBalancerStrategy = {}));
export var ThrottleModeType;
(function (ThrottleModeType) {
    ThrottleModeType["DISABLED"] = "disabled";
    ThrottleModeType["CONCURRENCY"] = "concurrency";
    ThrottleModeType["RPS"] = "rps";
})(ThrottleModeType || (ThrottleModeType = {}));
export var QueueOrdering;
(function (QueueOrdering) {
    QueueOrdering["FIFO"] = "fifo";
    QueueOrdering["LIFO"] = "lifo";
})(QueueOrdering || (QueueOrdering = {}));
//# sourceMappingURL=configs.js.map