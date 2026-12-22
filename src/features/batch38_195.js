// Feature 196: refactor: simplify priority calculation
export const calculatePriority = (items, priority) => items.map(item => ({ item, score: priority(item) })).sort((a, b) => b.score - a.score);