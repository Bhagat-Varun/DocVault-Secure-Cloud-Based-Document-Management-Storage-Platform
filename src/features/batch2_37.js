// Feature 37: fix: fix race condition in API calls
export const withRetry = async (fn, options = {}) => {
  const { maxRetries = 3, delay = 1000 } = options;
  let attempts = 0;
  
  while (attempts < maxRetries) {
    try {
      return await fn();
    } catch (error) {
      attempts++;
      if (attempts >= maxRetries) throw error;
      await new Promise(resolve => setTimeout(resolve, delay * attempts));
    }
  }
};