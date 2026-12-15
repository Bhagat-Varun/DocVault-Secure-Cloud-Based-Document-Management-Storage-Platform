// Feature 139: refactor: simplify document version comparison
export const compareVersions = (v1, v2) => {
  const parse = (v) => v.split('.').map(Number);
  const a = parse(v1);
  const b = parse(v2);
  
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const n1 = a[i] || 0;
    const n2 = b[i] || 0;
    if (n1 > n2) return 1;
    if (n1 < n2) return -1;
  }
  return 0;
};