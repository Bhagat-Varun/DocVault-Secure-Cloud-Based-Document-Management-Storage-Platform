// Feature 103: fix: handle token refresh errors
export const handleTokenRefreshError = (error) => {
  if (error.error === 'invalid_grant') {
    TokenManager.tokens.delete('access_token');
    TokenManager.setToken('', '');
    window.location.href = '/login';
  }
};