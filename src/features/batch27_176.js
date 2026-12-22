// Feature 177: fix: handle webhook errors
export const safeWebhook = (event) => {
  if (!event || event.type === 'unknown') return { status: 'error', message: 'Invalid event' };
  return webhookHandler(event);
};