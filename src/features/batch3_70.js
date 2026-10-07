// Feature 70: refactor: restructure logging module
export const Logging = {
  levels: {
    error: 0,
    warn: 1,
    info: 2,
    debug: 3,
  },
  log: (level, message, context) => {
    if (Logging.levels[level] >= Logging.levels.info) {
      console[level](`[${Logging.levels[level]}] ${message}`, context || '');
    }
  },
  setLevel: (level) => {
    Logging.levels.info = Logging.levels[level] || Logging.levels.info;
  },
};