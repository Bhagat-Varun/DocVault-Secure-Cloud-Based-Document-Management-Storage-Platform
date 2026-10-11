// Feature 75: feat: add document expiration feature
export const DocumentLifecycle = {
  checkExpiration: (doc) => {
    if (!doc.expiryDate) return 'active';
    const now = new Date();
    const expiry = new Date(doc.expiryDate);
    if (now > expiry) return 'expired';
    const daysSinceExpiry = Math.floor(
      (now - expiry) / (1000 * 60 * 60 * 24)
    );
    return `${daysSinceExpiry} days expired`;
  },
  extendExpiration: (doc, additionalDays) => {
    const expiry = new Date(doc.expiryDate);
    expiry.setDate(expiry.getDate() + additionalDays);
    return { ...doc, expiryDate: expiry.toISOString() };
  },
};