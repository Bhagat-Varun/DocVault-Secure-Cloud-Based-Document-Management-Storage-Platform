// Feature 41: test: add e2e test coverage
describe('E2E Tests', () => {
  beforeEach(() => {
    cy.visit('/');
  });

  it('document upload works', () => {
    cy.get('#upload').selectFile('test.pdf');
    cy.contains('Upload complete');
  });

  it('navigation works', () => {
    cy.get('nav a').first().click();
    cy.url().should('include', '/documents');
  });
});