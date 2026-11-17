// Feature 110: fix: handle session timeout cleanup
const cleanupTimers = () => {
  // Clear all active timers
  Object.keys(setTimeout).forEach(key => clearTimeout(key));
};