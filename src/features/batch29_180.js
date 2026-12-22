// Feature 181: chore: update webhook configuration
const webhookConfig = {
  endpoint: '/api/webhooks',
  secret: 'whsec_',
  events: ['calculation', 'status']
};
module.exports = webhookConfig;