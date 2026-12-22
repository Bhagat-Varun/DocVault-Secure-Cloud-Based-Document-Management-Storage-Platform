// Feature 195: fix: handle priority sorting edge cases
export const safePrioritizedBatch = (items, batchSize, priority) => {
  if (!priority) return batchProcess(items, batchSize);
  return prioritizedBatch(items, batchSize, priority);
};