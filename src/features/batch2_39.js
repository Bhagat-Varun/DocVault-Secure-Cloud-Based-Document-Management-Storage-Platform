// Feature 39: refactor: extract common utilities
export const utils = {
  capitalize: (str) => str.charAt(0).toUpperCase() + str.slice(1),
  debounce: (func, wait) => { let timeout; return (...args) => { clearTimeout(timeout); timeout = setTimeout(() => func.apply(this, args), wait || 100); }; },
  throttle: (func, limit) => { let inThrottle; return function(...args) { if (!inThrottle) { func.apply(this, args); inThrottle = setTimeout(() => func.apply(this, args), limit); } }; }
};