// Feature 198: test: add priority calculation tests
describe('Priority Calculation', () => {
  test('sorts items by priority', () => {
    const items = [{ name: 'a' }, { name: 'b' }, { name: 'c' }];
    const priority = (item) => item.name === 'a' ? 3 : item.name === 'b' ? 2 : 1;
    const result = calculatePriority(items, priority);
    expect(result[0].item.name).toBe('a');
    expect(result[1].item.name).toBe('b');
    expect(result[2].item.name).toBe('c');
  });
});