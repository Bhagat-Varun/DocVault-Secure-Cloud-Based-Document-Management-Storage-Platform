// Feature 89: feat: add experimental feature flag system
export const FeatureFlags = {
  flags: new Map(),
  enable: (flagName) => {
    FeatureFlags.flags.set(flagName, true);
  },
  disable: (flagName) => {
    FeatureFlags.flags.set(flagName, false);
  },
  isEnabled: (flagName) => {
    return FeatureFlags.flags.get(flagName) === true;
  }
};