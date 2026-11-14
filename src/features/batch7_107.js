// Feature 107: fix: refresh token rotation
export const TokenRotator = {
  currentToken: null,
  rotate: async () => {
    const newToken = await refreshToken();
    TokenRotator.currentToken = newToken;
    TokenManager.setToken(newToken, calculateNewExpiry());
    return newToken;
  }
};