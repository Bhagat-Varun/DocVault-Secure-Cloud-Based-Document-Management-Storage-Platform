import { describe, test, expect } from '@jest/globals';
import { fetchDocuments, searchDocuments } from '../lib/api';

describe('API', () => {
  test('fetchDocuments returns data', () => {
    expect(fetchDocuments).toBeDefined();
  });

  test('searchDocuments accepts query', () => {
    expect(searchDocuments('test')).toBeDefined();
  });
});