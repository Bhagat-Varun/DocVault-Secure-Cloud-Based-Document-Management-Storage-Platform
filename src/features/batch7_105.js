// Feature 105: fix: session timeout handler
const SessionTimeout = {
  timeout: null,
  start: (duration) => {
    SessionTimeout.timeout = setTimeout(() => {
      SessionTimeout.logout();
    }, duration);
  },
  stop: () => {
    clearTimeout(SessionTimeout.timeout);
  },
  logout: () => {
    // Clear all auth state
    TokenManager.tokens.clear();
    authState.user = null;
    authState.token = null;
    SessionTimeout.stop();
  }
};