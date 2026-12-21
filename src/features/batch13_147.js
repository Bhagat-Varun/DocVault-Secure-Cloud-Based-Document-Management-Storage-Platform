// Feature 147: refactor: simplify metrics logging
export const logMetrics = (level, message) => {
  const levels = ['error', 'warn', 'info', 'debug'];
  if (levels.includes(level)) {
    console[level](`[${level.toUpperCase()}] ${message}`);
  }
};