import { useEffect } from 'react';

const AppShell = ({ children }) => {
  useEffect(() => {
    document.title = 'Decvault';
  }, [children]);

  return <div>{children}</div>;
};

export default AppShell;