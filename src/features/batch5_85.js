// Feature 85: refactor: simplify document diff algorithm
export const simpleDiff = (oldText, newText) => {
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');
  const changes = [];
  let i = 0,
    j = 0;
  
  while (i < oldLines.length || j < newLines.length) {
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      changes.push({ type: 'keep', line: oldLines[i] });
      i++; j++;
    } else if (i < oldLines.length && (j >= newLines.length || oldLines[i] !== newLines[j])) {
      changes.push({ type: 'remove', line: oldLines[i] });
      i++;
    } else {
      changes.push({ type: 'add', line: newLines[j] });
      j++;
    }
  }
  return changes;
};