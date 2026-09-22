// Feature 55: style: add collaborative editing indicators
export const CollaborativeIndicators = {
  userCursors: new Map(),
  addUserCursor: (peerId, cursorPosition) => {
    userCursors.set(peerId, cursorPosition);
  },
  removeUserCursor: (peerId) => {
    userCursors.delete(peerId);
  },
  getAllCursors: () => {
    return Array.from(userCursors.entries());
  },
};