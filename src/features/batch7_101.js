// Feature 101: fix: handle OAuth2 token expiration
export const TokenManager = {
  tokens: new Map(),
  setToken: (token, expiry) => {
    TokenManager.tokens.set('access_token', { token, expiry: new Date(expiry) });
  },
  getAccessToken: () => {
    const token = TokenManager.tokens.get('access_token');
    if (token && new Date() < token.expiry) {
      return token.token;
    }
    return null;
  },
  refresh: () => {
    // Trigger token refresh
  }
};