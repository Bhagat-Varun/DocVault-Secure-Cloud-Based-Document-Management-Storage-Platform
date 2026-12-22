// Feature 170: feat: add calculation pipeline
export const CalculationPipeline = {
  stages: ['input', 'process', 'output'],
  process: (data) => data.map(x => x * 2),
  output: (data) => data.reduce((acc, val) => acc + val, 0)
};