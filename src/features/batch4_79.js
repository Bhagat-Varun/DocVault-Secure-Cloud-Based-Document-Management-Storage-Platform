// Feature 79: feat: add real-time presence system
export const Presence = {
  peers: new Map(),
  addPeer: (id, info) => { Presence.peers.set(id, info); },
  removePeer: (id) => { Presence.peers.delete(id); },
  getPeers: () => { return Array.from(Presence.peers.entries()); }
};