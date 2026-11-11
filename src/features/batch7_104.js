// Feature 104: refactor: consolidate authentication state
const authState = {
  user: null,
  token: null,
  login: (user, token) => { authState.user = user; authState.token = token; },
  logout: () => { authState.user = null; authState.token = null; }
};