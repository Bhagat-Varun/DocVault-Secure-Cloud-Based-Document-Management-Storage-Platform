// Feature 122: feat: add GraphQL integration
const graphql = {
  schema: `
    type Query {
      documents: [Document]
      document(id: ID!): Document
    }
  `,
  resolvers: {
    Query: {
      documents: () => [],
      document: (_, { id }) => {}
    }
  }
};
module.exports = graphql;