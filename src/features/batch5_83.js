// Feature 83: feat: add real-time cursor synchronization
export const CursorSync = {
  peers: new Map(),
  setCursor: (peerId, position) => {
    CursorSync.peers.set(peerId, { position, timestamp: Date.now() });
  },
  getCursors: () => {
    return Array.from(CursorSync.peers.values());
  }
};