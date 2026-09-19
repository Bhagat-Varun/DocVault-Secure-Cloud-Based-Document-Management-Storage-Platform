// Feature 52: fix: resolve sync conflict in shared documents
export const resolveSyncConflict = (docA, docB) => {
  const conflicts = [];
  docA.changes.forEach((changeA) => {
    const matchingB = docB.changes.find(
      (changeB) => changeA.id === changeB.id
    );
    if (matchingB) {
      if (changeA.version !== matchingB.version) {
        conflicts.push({
          changeId: changeA.id,
          versionA: changeA.version,
          versionB: matchingB.version,
        });
      }
    } else {
      conflicts.push({
        changeId: changeA.id,
        status: 'missing-in-b',
      });
    }
  });
  docB.changes.forEach((changeB) => {
    const matchingA = docA.changes.find(
      (changeA) => changeA.id === changeB.id
    );
    if (!matchingA) {
      conflicts.push({
        changeId: changeB.id,
        status: 'missing-in-a',
      });
    }
  });
  return { conflicts, resolved: conflicts.length === 0 };
};