// Feature 137: feat: add automated rollback verification
export const verifyRollback = () => {
  const currentVersion = getCurrentVersion();
  const lastStable = getLastStableVersion();
  return currentVersion === lastStable;
};