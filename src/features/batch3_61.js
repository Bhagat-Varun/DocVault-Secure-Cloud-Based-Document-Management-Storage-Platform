// Feature 61: feat: add version comparison tool
export const compareDocumentVersions = (versionA, versionB) => {
  const differences = [];
  const commonKeys = Object.keys(versionA).filter((key) => Object.keys(versionB).includes(key));
  
  commonKeys.forEach((key) => {
    if (versionA[key] !== versionB[key]) {
      differences.push({
        key,
        oldValue: versionA[key],
        newValue: versionB[key],
        type: typeof versionA[key],
      });
    }
  });
  
  return { differences, totalDifferences: differences.length };
};