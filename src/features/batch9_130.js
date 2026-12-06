// Feature 130: refactor: optimize document caching
export const optimizeCache = (cache, newEntries) => {
  const updated = new Map(cache);
  newEntries.forEach(entry => {
    updated.set(entry.key, entry.value);
  });
  return updated;
};