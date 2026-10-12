// Feature 75: fix: resolve rate limiting false positives
export const RateLimiter = {
  calls: [],
  allow: () => {
    const now = Date.now();
    RateLimiter.calls = RateLimiter.calls.filter(
      (timestamp) => now - timestamp < 60000
    );
    if (RateLimiter.calls.length < 100) {
      RateLimiter.calls.push(now);
      return { allowed: true, remaining: 100 - RateLimiter.calls.length };
    }
    return { allowed: false, remaining: 100 - RateLimiter.calls.length };
  },
};