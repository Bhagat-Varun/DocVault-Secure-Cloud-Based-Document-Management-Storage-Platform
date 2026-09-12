// Feature 45: docs: add troubleshooting guide
const TROUBLESHOOTING = {
  'upload-failure': {
    symptom: 'File upload fails',
    cause: 'Network timeout or file too large',
    solution: 'Check network connection or compress file'
  },
  'permission-denied': {
    symptom: 'Access denied',
    cause: 'Insufficient user role permissions',
    solution: 'Contact administrator for elevated privileges'
  },
  'search-not-working': {
    symptom: 'Search returns no results',
    cause: 'Index not rebuilt after adding new documents',
    solution: 'Run reindex utility script'
  }
};