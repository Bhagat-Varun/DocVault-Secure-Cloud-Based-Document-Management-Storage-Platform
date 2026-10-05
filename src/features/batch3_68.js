// Feature 68: fix: resolve log entry duplication
export const deduplicateAuditLog = (entries) => {
  const seen = new Set();
  return entries.filter((entry) => {
    const key = `${entry.userId}-${entry.action}-${entry.timestamp}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
};