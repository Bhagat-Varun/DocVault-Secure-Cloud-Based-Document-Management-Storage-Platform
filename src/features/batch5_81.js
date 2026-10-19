// Feature 81: fix: resolve race condition in shared document editing
export const resolveEditConflict = (localEdits, remoteEdits) => {
  const merged = [];
  const conflicts = [];
  
  localEdits.forEach(localEdit => {
    const matchingRemote = remoteEdits.find(
      remoteEdit => remoteEdit.editId === localEdit.editId
    );
    if (matchingRemote) {
      // Check if edits conflict on same position
      if (matchingRemote.startPos === localEdit.startPos) {
        conflicts.push(localEdit.editId);
        // Remote wins for same position
        merged.push(matchingRemote);
      } else {
        // Both can coexist at different positions
        merged.push(localEdit);
        merged.push(matchingRemote);
      }
    } else {
      merged.push(localEdit);
    }
  });
  
  // Add remote-only edits
  remoteEdits.forEach(remoteEdit => {
    if (!localEdits.some(localEdit => localEdit.editId === remoteEdit.editId)) {
      merged.push(remoteEdit);
    }
  });
  
  return { merged, conflicts };
};