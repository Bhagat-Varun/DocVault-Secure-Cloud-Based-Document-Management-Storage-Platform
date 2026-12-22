// Feature 183: fix: handle batch processing edge cases
export const safeBatchProcess = (items, batchSize) => {
  if (batchSize <= 0) return [];
  return batchProcess(items, batchSize);
};