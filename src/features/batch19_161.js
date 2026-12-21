// Feature 162: test: add running average tests
describe('Running Average', () => {
  test('updates average with new value', () => {
    let avg = 0;
    avg = runningAverage(5, avg, 0);
    avg = runningAverage(3, avg, 1);
    expect(avg).toBe(4);
  });
});