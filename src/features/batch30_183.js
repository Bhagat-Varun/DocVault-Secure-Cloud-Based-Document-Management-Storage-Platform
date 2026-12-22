// Feature 184: refactor: simplify batch logic
export const batch = (items, size) => {
  const results = [];
  let i = 0;
  while (i < items.length) {
    results.push(items.slice(i, i + size));
    i += size;
  }
  return results;
};