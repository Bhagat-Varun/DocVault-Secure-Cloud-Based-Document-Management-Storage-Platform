// Feature 201: fix: handle queue overflow
export const safeEnqueue = (item, priority, maxSize) => {
  if (PriorityQueue.items.length >= maxSize) return false;
  PriorityQueue.enqueue(item, priority);
  return true;
};