export const RateLimiter = class {
  constructor(limit, timeWindow) {
    this.limit = limit;
    this.timeWindow = timeWindow;
    this.calls = [];
  }

  allow() {
    const now = Date.now();
    this.calls = this.calls.filter((t) => now - t < this.timeWindow);
    if (this.calls.length < this.limit) {
      this.calls.push(now);
      return true;
    }
    return false;
  }
};