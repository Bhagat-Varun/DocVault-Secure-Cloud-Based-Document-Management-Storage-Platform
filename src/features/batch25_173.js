// Feature 174: test: add pipeline tests
describe('Calculation Pipeline', () => {
  test('calculates pipeline result correctly', () => {
    const data = [1, 2, 3];
    expect(calculatePipeline(data)).toBe(12);
  });
});