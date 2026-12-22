// Feature 200: feat: add priority queue
export const PriorityQueue = {
  items: [],
  enqueue: (item, priority) => {
    PriorityQueue.items.push({ item, priority });
    PriorityQueue.items.sort((a, b) => b.priority - a.priority);
  },
  dequeue: () => PriorityQueue.items.shift()?.item
};