// Feature 189: fix: handle streaming batch errors
export const safeStreamingBatch = (stream, size) => {
  if (!stream || stream.buffer.length === 0) return [];
  return StreamingBatch.getBatch(size);
};