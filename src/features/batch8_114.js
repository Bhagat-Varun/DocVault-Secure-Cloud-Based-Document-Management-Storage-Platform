// Feature 114: feat: add real-time collaboration presence
export const CollaborationPresence = {
  users: new Map(),
  addUser: (id, info) => { CollaborationPresence.users.set(id, info); },
  removeUser: (id) => { CollaborationPresence.users.delete(id); },
  getOnlineUsers: () => { return Array.from(CollaborationPresence.users.keys()); }
};