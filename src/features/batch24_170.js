// Feature 171: fix: calculate pipeline result
export const calculatePipeline = (data) => CalculationPipeline.output(CalculationPipeline.process(data));