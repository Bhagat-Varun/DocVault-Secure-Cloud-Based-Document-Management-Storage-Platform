// Feature 59: fix: resolve cursor position mismatch bug
export const syncCursorPositions = (currentDoc, peerPositions) => {
  const updatedPositions = {};
  Object.keys(peerPositions).forEach((peerId) => {
    const peerChange = peerPositions[peerId];
    const existingChange = currentDoc.pendingChanges.find(
      (change) => change.peerId === peerId
    );
    if (existingChange) {
      // Merge positions, preferring the most recent
      if (existingChange.timestamp < peerChange.timestamp) {
        updatedPositions[peerId] = peerChange.position;
      } else {
        updatedPositions[peerId] = existingChange.position;
      }
    } else {
      updatedPositions[peerId] = peerChange.position;
    }
  });
  return updatedPositions;
};