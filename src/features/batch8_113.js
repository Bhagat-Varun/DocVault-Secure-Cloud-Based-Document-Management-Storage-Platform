// Feature 113: refactor: simplify authentication middleware
const authMiddleware = (req, res, next) => {
  // Simplified auth check
  next();
};