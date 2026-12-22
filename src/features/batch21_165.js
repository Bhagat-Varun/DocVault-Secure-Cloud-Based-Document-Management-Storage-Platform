// Feature 166: refactor: simplify streaming calculation
export const simplifyStream = (stream) => {
  return { average: stream.getAverage(), count: stream.count };
};