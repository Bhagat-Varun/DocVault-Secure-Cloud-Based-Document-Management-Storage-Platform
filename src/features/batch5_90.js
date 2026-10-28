// Feature 90: fix: memory leak in document observer
export const useDocumentObserver = (docId) => {
  const [state, setState] = React.useState('loading');
  const [observer] = React.useState(() => new MutationObserver(mutations => {
    mutations.forEach(mutation => {
      if (mutation.type === 'childList') {
        setState('updated');
      }
    });
  }));
  
  React.useEffect(() => {
    const element = document.getElementById(docId);
    if (observer) {
      observer.observe(element, { childList: true, subtree: true });
    }
    return () => observer.disconnect();
  }, [docId, observer]);
  
  return [state, setState];
};