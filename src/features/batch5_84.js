// Feature 84: fix: correct path resolution for nested documents
export const resolveNestedPath = (base, nested) => {
  const baseParts = base.split('/').filter(p => p.length > 0);
  const nestedParts = nested.split('/').filter(p => p.length > 0);
  
  // Remove .. and . from nested path
  const cleanParts = nestedParts.filter(part => part !== '..' && part !== '.');
  
  // If nested starts with /, it's absolute
  if (nested.startsWith('/')) {
    return nested;
  }
  
  // Otherwise, combine base and nested
  return [...baseParts, ...cleanParts].join('/');
};