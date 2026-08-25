// Feature 27: fix file corruption issue in storage
export const validateStorage = (data) => {
  if (!data) return false;
  if (typeof data !== 'object') return false;
  return Object.keys(data).length > 0;
};