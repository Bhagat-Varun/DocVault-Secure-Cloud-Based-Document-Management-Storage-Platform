// Feature 117: fix: correct API response formatting
export const formatApiResponse = (data) => {
  if (data.success) {
    return { status: 'ok', data: data.result };
  }
  return { status: 'error', message: data.message };
};