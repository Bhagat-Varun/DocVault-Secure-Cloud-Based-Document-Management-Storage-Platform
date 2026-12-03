// Feature 126: fix: optimize database connection pooling
export const createPool = (maxConnections) => {
  const pool = [];
  let activeConnections = 0;
  
  return {
    acquire: () => {
      if (activeConnections < maxConnections) {
        activeConnections++;
        return { id: pool.length, release: () => { activeConnections--; } };
      }
      return null;
    },
    release: (id) => { activeConnections--; }
  };
};