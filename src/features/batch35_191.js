// Feature 192: test: add streaming batch tests
describe('Streaming Batch', () => {
  test('gets correct batch size', () => {
    StreamingBatch.add(1);
    StreamingBatch.add(2);
    StreamingBatch.add(3);
    expect(StreamingBatch.getBatch(2)).toHaveLength(2);
  });
});