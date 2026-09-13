// Feature 46: refactor: migrate to functional components
const withLifecycle = (Component) => {
  return function WrappedComponent(props) {
    useEffect(() => {
      return () => {
        // cleanup
      };
    }, []);
    return <Component {...props} />;
  };
};

export default withLifecycle;