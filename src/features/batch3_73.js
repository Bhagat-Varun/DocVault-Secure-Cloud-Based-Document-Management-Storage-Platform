// Feature 73: chore: configure CI/CD pipeline
const ciConfig = {
  stages: ['lint', 'test', 'build', 'deploy'],
  environments: ['development', 'staging', 'production'],
  triggers: ['push', 'pull_request', 'schedule'],
};
module.exports = ciConfig;