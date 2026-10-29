// Feature 91: refactor: extract common API utilities
export const apiUtils = {
  buildQueryString: (params) => {
    return Object.keys(params)
      .filter(k => params[k] !== undefined && params[k] !== null)
      .map(k => encodeURIComponent(k) + '=' + encodeURIComponent(params[k]))
      .join('&');
  },
  parseResponse: (response) => {
    if (!response.ok) throw new Error('API error: ' + response.status);
    return response.json();
  }
};