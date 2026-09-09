// Feature 42: chore: configure CI/CD pipeline
const ciConfig = {
  platforms: ['github-actions', 'gitlab-ci', 'circle-ci'],
  steps: ['lint', 'test', 'build', 'deploy'],
  environments: ['development', 'staging', 'production']
};
module.exports = ciConfig;