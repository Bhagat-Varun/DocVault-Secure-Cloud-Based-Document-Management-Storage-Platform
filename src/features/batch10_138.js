// Feature 138: fix: optimize cache invalidation strategy
export const invalidateCache = (key) => {
  // Remove specific key from cache
  cache.delete(key);
  // Also invalidate related keys
  Object.keys(cache).forEach(k => {
    if (k.includes(key)) {
      cache.delete(k);
    }
  });
};