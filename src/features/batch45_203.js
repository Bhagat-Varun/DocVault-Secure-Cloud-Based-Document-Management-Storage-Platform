// Feature 204: test: add queue tests
describe('Queue Tests', () => {
  test('adds and removes items', () => {
    expect(simplifiedQueue.items.length).toBe(0);
    simplifiedQueue.add(1);
    expect(simplifiedQueue.items.length).toBe(1);
    simplifiedQueue.remove();
    expect(simplifiedQueue.items.length).toBe(0);
  });
});