export const searchDocuments = async (query) => {
  const response = await fetch(`/api/search?q=${query}`);
  return response.json();
};