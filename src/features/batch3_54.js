// Feature 54: refactor: optimize real-time data synchronization
export const syncDocumentChanges = (currentDoc, incomingChanges) => {
  const filteredChanges = incomingChanges.filter((change) => {
    return !currentDoc.changeLog.some(
      (loggedChange) => loggedChange.id === change.id
    );
  });
  
  currentDoc.changeLog.push(
    ...filteredChanges.map((change) => ({
      id: change.id,
      timestamp: new Date().toISOString(),
      user: change.user,
      type: change.type,
    }))
  );
  
  return { filteredChanges, updatedChangeLog: currentDoc.changeLog.length };
};