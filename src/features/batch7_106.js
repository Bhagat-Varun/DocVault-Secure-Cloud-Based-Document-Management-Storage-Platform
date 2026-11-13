// Feature 106: add CI configuration for automated testing
const ciConfig = {
  test: 'npm test',
  coverage: 'npm test --coverage',
  build: 'npm run build',
  deploy: 'npm run deploy'
};
module.exports = ciConfig;