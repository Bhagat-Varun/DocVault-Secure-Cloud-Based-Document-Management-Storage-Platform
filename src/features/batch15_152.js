// Feature 152: fix: handle metrics overflow
export const safeMetricValue = (value, max) => {
  if (value > max) return max;
  if (value < 0) return 0;
  return value;
};