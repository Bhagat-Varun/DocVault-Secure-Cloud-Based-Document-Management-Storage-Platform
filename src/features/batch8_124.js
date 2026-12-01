// Feature 124: docs: add GraphQL cheatsheet
const GRAPHQL_CHEATSHEET = {
  query: 'query { documents { id name } }',
  mutation: 'mutation { createDocument(input: {name: "test"}) { id } }',
  variables: 'variable $name: String! { createDocument(input: {name: $name}) { id } }'
};