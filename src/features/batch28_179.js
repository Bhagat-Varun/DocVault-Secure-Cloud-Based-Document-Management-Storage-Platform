// Feature 180: test: add webhook tests
describe('Webhook Tests', () => {
  test('processes valid events', () => {
    const result = processWebhook([{ type: 'calculation', data: [1, 2, 3] }]);
    expect(result.length).toBe(1);
  });
  test('filters out errors', () => {
    const result = processWebhook([{ type: 'unknown' }]);
    expect(result.length).toBe(0);
  });
});