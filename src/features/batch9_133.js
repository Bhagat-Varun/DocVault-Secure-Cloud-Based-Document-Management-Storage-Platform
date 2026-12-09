// Feature 133: chore: update cache warming configuration
const cacheWarming = {
  enabled: true,
  interval: 300000,
  priority: ['frequently-accessed', 'recently-added']
};
module.exports = cacheWarming;