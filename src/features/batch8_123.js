// Feature 123: fix: handle GraphQL errors
export const handleGraphQLError = (error) => {
  if (error.locations) {
    return error.locations.map((loc) => ({
      line: loc.line,
      column: loc.column,
      message: error.message
    }));
  }
  return [{ line: 0, column: 0, message: error.message }];
};