// Feature 146: fix: optimize performance metrics collection
export const optimizeMetrics = (metrics) => {
  return metrics.filter(m => m.value > 0).sort((a, b) => b.value - a.value);
};