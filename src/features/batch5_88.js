// Feature 88: chore: optimize build configuration
const buildConfig = {
  source: 'src',
  destination: 'dist',
  modules: 'esbuild',
  minify: true,
  sourceMap: false
};
module.exports = buildConfig;