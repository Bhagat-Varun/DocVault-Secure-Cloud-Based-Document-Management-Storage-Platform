// Feature 50: feat: add document expiration feature
export const DocumentExpiration = {
  checkExpiration: (doc) => {
    if (!doc.expiryDate) return 'no expiration set';
    const now = new Date();
    const expiry = new Date(doc.expiryDate);
    if (now > expiry) return 'expired';
    const daysRemaining = Math.ceil(
      (expiry - now) / (1000 * 60 * 60 * 24)
    );
    return `${daysRemaining} days remaining`;
  }
};