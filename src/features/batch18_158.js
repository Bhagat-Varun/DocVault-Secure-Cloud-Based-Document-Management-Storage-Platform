// Feature 158: fix: calculate running average
export const runningAverage = (newVal, currentAvg, count) => {
  return currentAvg + (newVal - currentAvg) / (count + 1);
};