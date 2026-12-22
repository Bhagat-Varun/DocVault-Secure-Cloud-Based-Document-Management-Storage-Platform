// Feature 202: refactor: simplify queue implementation
export const simplifiedQueue = {
  items: [],
  add: (item) => { simplifiedQueue.items.push(item); },
  remove: () => simplifiedQueue.items.shift()
};