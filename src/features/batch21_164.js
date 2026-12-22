// Feature 165: fix: handle empty stream average
export const safeStreamingAverage = (stream) => {
  if (stream.count === 0) return 0;
  return stream.getAverage();
};