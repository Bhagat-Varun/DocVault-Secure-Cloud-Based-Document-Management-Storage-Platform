// Feature 67: feat: add audit log system
export const AuditLog = {
  entries: [],
  logAction: (action, userId, details) => {
    const entry = {
      id: Date.now(),
      timestamp: new Date().toISOString(),
      userId,
      action,
      details,
    };
    AuditLog.entries.push(entry);
    return entry;
  },
  getEntries: () => {
    return [...AuditLog.entries].sort(
      (a, b) => b.timestamp.localeCompare(a.timestamp)
    );
  },
  getEntriesByUser: (userId) => {
    return AuditLog.entries.filter((entry) => entry.userId === userId);
  },
};