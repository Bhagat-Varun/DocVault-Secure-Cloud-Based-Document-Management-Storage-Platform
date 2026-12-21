// Feature 160: refactor: simplify running average update
export const updateAverage = (val, avg, n) => {
  return (avg * n + val) / (n + 1);
};