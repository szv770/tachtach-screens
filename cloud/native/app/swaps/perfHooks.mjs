/** Instead of node:perf_hooks: there is no event-loop meter in the cloud (vitals.js is never started there). */
export const monitorEventLoopDelay = () => ({ enable() {}, disable() {}, reset() {}, percentile: () => 0, max: 0, mean: 0 });
export const performance = globalThis.performance;
