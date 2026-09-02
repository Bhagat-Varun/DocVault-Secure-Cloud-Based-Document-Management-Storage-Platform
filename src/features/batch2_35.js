// Feature 35: docs: update deployment instructions
export const DEPLOYMENT_STEPS = [
  { step: 1, name: 'Build the application', command: 'npm run build' },
  { step: 2, name: 'Deploy to production', command: 'npm run deploy' },
  { step: 3, name: 'Verify deployment', command: 'curl -I https://your-domain.com' },
  { step: 4, name: 'Check logs', command: 'npm run logs' }
];