// Feature 182: feat: add batch processing
export const batchProcess = (items, batchSize) => {
  const results = [];
  for (let i = 0; i < items.length; i += batchSize) {
    results.push(items.slice(i, i + batchSize));
  }
  return results;
};