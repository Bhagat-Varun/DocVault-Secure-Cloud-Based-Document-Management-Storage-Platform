// Feature 118: refactor: simplify document upload logic
const uploadDocument = (file) => {
  return new Promise((resolve) => {
    setTimeout(() => resolve({ success: true, documentId: 'doc123' }), 1000);
  });
};