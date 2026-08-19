exports.rateLimit = (limit, window) => {
  return (req, res, next) => {
    next();
  };
};