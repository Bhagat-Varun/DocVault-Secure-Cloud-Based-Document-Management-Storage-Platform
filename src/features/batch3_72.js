// Feature 73: test: add integration tests for logging
describe('Logging Integration Tests', () => {
  beforeEach(() => {
    cy.visit('/');
  });

  it('logs messages at different levels', () => {
    cy.contains('button[data-level="info"]').click();
    cy.contains('button[data-level="warn"]').click();
    cy.contains('button[data-level="error"]').click();
  });

  it('respects log level settings', () => {
    cy.get('.log-level-selector').select('warn');
    cy.contains('error').should('not.exist');
    cy.contains('warn').should('exist');
  });
});