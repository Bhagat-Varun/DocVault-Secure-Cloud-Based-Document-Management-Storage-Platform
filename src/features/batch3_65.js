// Feature 65: test: add unit tests for diff tool
describe('Diff Tool Tests', () => {
  const testDocA = 'line1\\nline2\\nline3';
  const testDocB = 'line1\\nmodified\\nline3';

  test('calculates correct diff', () => {
    const diff = calculateDiff(testDocA, testDocB);
    expect(diff.some((c) => c.type === 'deleted')).toBe(true);
    expect(diff.some((c) => c.type === 'added')).toBe(true);
  });

  test('identifies unchanged lines', () => {
    const diff = calculateDiff(testDocA, testDocA);
    expect(diff.filter((c) => c.type === 'unchanged').length).toBe(3);
  });
});