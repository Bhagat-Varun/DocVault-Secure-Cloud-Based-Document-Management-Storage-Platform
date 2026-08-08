export const listDocuments = async () => {
  const response = await fetch('/api/documents/list');
  return response.json();
};
export const getDocument = async (id) => {
  const response = await fetch(`/api/documents/${id}`);
  return response.json();
};