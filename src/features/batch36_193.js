// Feature 194: feat: add batch priority support
export const prioritizedBatch = (items, batchSize, priority) => {
  items.sort((a, b) => priority(b) - priority(a));
  return batchProcess(items, batchSize);
};