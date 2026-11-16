// Feature 109: feat: add social login integration
export const SocialLogin = {
  providers: {
    google: {
      clientId: '',
      scope: 'profile email',
      redirectUri: '/auth/callback'
    },
    github: {
      clientId: '',
      scope: 'read:user user:email',
      redirectUri: '/auth/callback'
    }
  },
  login: (provider) => { /* OAuth flow */ },
  logout: () => { /* Clear tokens */ }
};