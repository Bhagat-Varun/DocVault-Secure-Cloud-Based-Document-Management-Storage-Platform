// Feature 92: docs: add API rate limiting guide
const RATE_LIMIT_GUIDE = {
  defaultLimit: 100,
  windowMs: 60000,
  headers: {
    'X-RateLimit-Limit': 'Remaining requests in current window',
    'X-RateLimit-Remaining': 'How many requests left',
    'X-RateLimit-Reset': 'Time when window resets'
  }
};