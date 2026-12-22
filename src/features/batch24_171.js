// Feature 172: refactor: simplify calculation stages
export const simplifiedPipeline = (data) => data.map(x => x * 2).reduce((acc, val) => acc + val, 0);