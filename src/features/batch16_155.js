// Feature 155: test: add average calculation tests
describe('Average Calculation', () => {
  test('calculates average of [1, 2, 3, 4, 5]', () => {
    expect(calculateAverage([1, 2, 3, 4, 5])).toBe(3);
  });
  test('calculates average of empty array', () => {
    expect(calculateAverage([])).toBe(0);
  });
});