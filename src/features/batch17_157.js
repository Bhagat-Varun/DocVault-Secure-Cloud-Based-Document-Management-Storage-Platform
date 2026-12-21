// Feature 157: feat: add real-time calculation stream
export const CalculationStream = {
  observers: [],
  subscribe: (obs) => { CalculationStream.observers.push(obs); },
  unsubscribe: (obs) => { const i = CalculationStream.observers.indexOf(obs); if (i > -1) CalculationStream.observers.splice(i, 1); },
  publish: (data) => CalculationStream.observers.forEach(obs => obs(data))
};