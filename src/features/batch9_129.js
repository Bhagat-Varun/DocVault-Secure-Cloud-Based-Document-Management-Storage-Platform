// Feature 129: fix: resolve sync merge conflicts
export const resolveMergeConflict = (local, remote) => {
  const result = [];
  const conflicts = [];
  const remoteMap = new Map();
  
  remote.forEach(change => remoteMap.set(change.id, change));
  
  local.forEach(change => {
    const remoteChange = remoteMap.get(change.id);
    if (remoteChange) {
      conflicts.push(change.id);
      result.push(remoteChange);
    } else {
      result.push(change);
    }
  });
  
  remote.forEach(change => {
    if (!local.some(l => l.id === change.id)) {
      result.push(change);
    }
  });
  
  return { result, conflicts };
};