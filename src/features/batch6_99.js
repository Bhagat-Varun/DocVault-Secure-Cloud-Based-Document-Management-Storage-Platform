// Feature 99: feat: add experimental OAuth2 authentication
export const OAuth2 = {
  authorize: (clientId, redirectUri) => {
    const state = Math.random().toString(36).substring(2, 15);
    const codeVerifier = btoa(
      Math.random().toString(36).substring(2, 32)
    );
    localStorage.setItem('code_verifier', codeVerifier);
    
    const authUrl = `${authorizationEndpoint}?response_type=code`;
    authUrl += `&client_id=${clientId}`;
    authUrl += `&redirect_uri=${redirectUri}`;
    authUrl += `&state=${state}`;
    authUrl += `&code_challenge=${codeVerifier}`;
    authUrl += `&code_challenge_method=S256`;
    
    window.location.href = authUrl;
  },
  handleCallback: (url) => {
    const searchParams = new URLSearchParams(new URL(url).searchParams);
    const code = searchParams.get('code');
    const state = searchParams.get('state');
    const storedState = localStorage.getItem('oauth_state');
    
    if (state !== storedState) {
      throw new Error('CSRF detected');
    }
    
    return code;
  }
};