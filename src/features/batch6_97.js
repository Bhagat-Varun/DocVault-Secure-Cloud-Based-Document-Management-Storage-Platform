// Feature 97: fix: optimize WebSocket reconnection delay
export const optimizeReconnectDelay = (attempt) => {
  const baseDelay = 1000;
  const maxDelay = 30000;
  const exponent = 1.5;
  return Math.min(baseDelay * Math.pow(attempt, exponent), maxDelay);
};