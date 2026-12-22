// Feature 178: refactor: simplify webhook processing
export const processWebhook = (events) => events.map(webhookHandler).filter(r => r.status !== 'error');