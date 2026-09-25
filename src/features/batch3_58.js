// Feature 58: feat: add presence awareness system
export const PresenceSystem = {
  users: new Map(),
  addUser: (userId, userInfo) => {
    PresenceSystem.users.set(userId, userInfo);
  },
  removeUser: (userId) => {
    PresenceSystem.users.delete(userId);
  },
  getUserPosition: (userId) => {
    return PresenceSystem.users.get(userId)?.position;
  },
  getAllUsers: () => {
    return Array.from(PresenceSystem.users.entries()).map(([id, info]) => ({
      id,
      ...info,
    }));
  },
};