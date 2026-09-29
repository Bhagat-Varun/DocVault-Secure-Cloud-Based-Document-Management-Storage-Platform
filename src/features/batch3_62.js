// Feature 62: fix: correct file diff highlighting
export const highlightDiff = (diff) => {
  return diff.replace(
    /\\b(-.*+)\\b/gu,
    '<del class="diff-deleted">$1</del>'
  ).replace(
    /\\b(+.*+)\\b/gu,
    '<ins class="diff-added">$1</ins>'
  );
};