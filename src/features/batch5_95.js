// Feature 95: docs: add debugging guide
const DEBUGGING_GUIDE = {
  websocketIssues: {
    symptom: 'Not receiving updates',
    checks: ['Connection status', 'Message format', 'Timeout settings'],
    solutions: ['Reconnect', 'Validate JSON', 'Increase timeout']
  },
  rateLimitIssues: {
    symptom: '429 Too Many Requests',
    checks: ['Rate limit headers', 'Request frequency'],
    solutions: ['Reduce request rate', 'Implement exponential backoff']
  }
};