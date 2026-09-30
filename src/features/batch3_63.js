// Feature 63: refactor: extract diff algorithm to utility
export const calculateDiff = (oldDoc, newDoc) => {
  const changes = [];
  const oldLines = oldDoc.split('\n');
  const newLines = newDoc.split('\n');
  
  // Simple diff algorithm
  let i = 0,
    j = 0;
  
  while (i < oldLines.length || j < newLines.length) {
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      changes.push({ type: 'unchanged', content: oldLines[i] });
      i++;
      j++;
    } else if (i < oldLines.length && (j >= newLines.length || oldLines[i] !== newLines[j])) {
      changes.push({ type: 'deleted', content: oldLines[i] });
      i++;
    } else if (j < newLines.length) {
      changes.push({ type: 'added', content: newLines[j] });
      j++;
    }
  }
  
  return changes;
};