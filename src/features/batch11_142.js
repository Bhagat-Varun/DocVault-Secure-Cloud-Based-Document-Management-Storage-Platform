// Feature 142: chore: optimize test suite configuration
const testConfig = {
  framework: 'jest',
  coverageThreshold: 80,
  testMatch: ['**/*.test.js'],
  transform: { '^.+\\.[jt]sx?$': 'babel-jest' }
};
module.exports = testConfig;