// Feature 141: test: add version comparison tests
describe('Version Comparison', () => {
  test('v1.2.3 > v1.2.2', () => {
    expect(compareVersions('1.2.3', '1.2.2')).toBe(1);
  });
  test('v1.2.3 < v1.2.4', () => {
    expect(compareVersions('1.2.3', '1.2.4')).toBe(-1);
  });
  test('v1.2.3 = v1.2.3', () => {
    expect(compareVersions('1.2.3', '1.2.3')).toBe(0);
  });
});