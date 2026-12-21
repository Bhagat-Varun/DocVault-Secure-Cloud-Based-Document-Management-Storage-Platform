// Feature 151: feat: add real-time metrics streaming
export const createMetricsStream = () => {
  const observers = [];
  return {
    subscribe: (observer) => observers.push(observer),
    unsubscribe: (observer) => {
      const index = observers.indexOf(observer);
      if (index > -1) observers.splice(index, 1);
    },
    publish: (data) => observers.forEach(obs => obs(data))
  };
};