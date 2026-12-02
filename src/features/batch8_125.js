// Feature 125: feat: add real-time collaboration presence indicators
export const PresenceIndicators = {
  users: new Map(),
  addUser: (id, info) => { PresenceIndicators.users.set(id, info); },
  removeUser: (id) => { PresenceIndicators.users.delete(id); },
  getUserCount: () => { return PresenceIndicators.users.size; }
};