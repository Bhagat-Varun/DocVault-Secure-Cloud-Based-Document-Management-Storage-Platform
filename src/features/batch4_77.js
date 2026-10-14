// Feature 77: fix: resolve sync conflict in shared documents
export const resolveSyncConflict = (changesA, changesB) => {
  const merged = [];
  const conflictIds = [];
  
  changesA.forEach(changeA => {
    const matchingB = changesB.find(changeB => changeB.id === changeA.id);
    if (matchingB) {
      conflictIds.push(changeA.id);
      // Remote wins for same ID
      merged.push(matchingB);
    } else {
      merged.push(changeA);
    }
  });
  
  // Add changes only in B
  changesB.forEach(changeB => {
    if (!changesA.some(changeA => changeA.id === changeB.id)) {
      merged.push(changeB);
    }
  });
  
  return { merged, conflictIds };
};