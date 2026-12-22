// Feature 168: test: add streaming average tests
describe('Streaming Average', () => {
  test('calculates average with multiple values', () => {
    const stream = StreamingAverage;
    stream.add(5);
    stream.add(3);
    stream.add(7);
    expect(stream.getAverage()).toBeCloseTo(5);
  });
});