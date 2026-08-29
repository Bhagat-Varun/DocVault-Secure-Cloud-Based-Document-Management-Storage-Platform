// Feature 31: test: add integration tests for uploads
export const uploadTestCases = [
  { name: 'valid upload', expected: 'success' },
  { name: 'invalid file type', expected: 'error' },
  { name: 'large file', expected: 'timeout' },
  { name: 'empty file', expected: 'error' }
];