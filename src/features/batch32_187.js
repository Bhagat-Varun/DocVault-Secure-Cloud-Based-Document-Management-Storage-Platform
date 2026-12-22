// Feature 188: feat: add streaming batch processor
export const StreamingBatch = {
  buffer: [],
  add: (item) => { StreamingBatch.buffer.push(item); },
  getBatch: (size) => StreamingBatch.buffer.slice(0, size),
  clear: () => { StreamingBatch.buffer = [] }
};