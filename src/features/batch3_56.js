// Feature 56: test: add end-to-end collaboration tests
describe('Collaboration Tests', () => {
  beforeEach(() => {
    cy.login('user1');
    cy.visit('/document/1');
  });

  it('allows multiple users to edit simultaneously', () => {
    cy.get('.collaboration-mode').trigger('focus');
    cy.user('user2').trigger('focus');
    cy.get('.cursor-user2').should('be.visible');
  });

  it('syncs changes across peers', () => {
    cy.get('.text-content').type('test change');
    cy.get('.sync-status').should('contain', 'synced');
  });
});