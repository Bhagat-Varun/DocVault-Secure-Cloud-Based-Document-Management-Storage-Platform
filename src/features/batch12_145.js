// Feature 145: feat: add performance monitoring API
export const getPerformanceMetrics = () => ({
  memoryUsage: process.memoryUsage(),
  uptime: process.uptime(),
  loadAverage: require('os').loadavg()
});