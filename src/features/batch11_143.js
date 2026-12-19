// Feature 143: feat: add integration test suite
const integrationTests = {
  'document workflow': () => cy.visit('/document/1'),
  'user authentication': () => cy.login('test@example.com'),
  'real-time updates': () => cy.wait('@websocket')
};
module.exports = integrationTests;