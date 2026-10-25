// Feature 87: test: add snapshot tests for UI changes
import { render } from '@testing-library/react';
import DiffViewer from '../DiffViewer';

test('snapshot matches expected UI', () => {
  const { asFragment } = render(<DiffViewer docA="old" docB="new" />);
  expect(asFragment()).toMatchSnapshot();
});