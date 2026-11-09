// Feature 102: refactor: simplify authentication flow
const authFlow = {
  state: 'login',
  setState: (newState) => { authFlow.state = newState; },
  login: () => { authFlow.state = 'authenticated'; },
  logout: () => { authFlow.state = 'logout'; }
};