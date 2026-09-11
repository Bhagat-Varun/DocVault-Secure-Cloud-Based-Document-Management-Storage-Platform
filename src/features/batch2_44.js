// Feature 44: fix: correct path resolution bug
export const resolvePath = (basePath, relativePath) => {
  const normalizedBase = basePath.replace(/[/]+$/, '');
  const normalizedRelative = relativePath.replace(/^[/]+/, '');
  return `${normalizedBase}/${normalizedRelative}`.replace(/\/+/g, '/');
};