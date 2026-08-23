import { useState, useEffect } from 'react';
import { fetchDocuments } from './lib/api';
import Documents from './pages/Documents';
import DocumentDetail from './pages/DocumentDetail';

const App = () => {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchDocuments().then((docs) => {
      setDocuments(docs);
      setLoading(false);
    });
  }, []);

  return (
    <div className="app">
      {!loading && <Documents />}
      {documents && <DocumentDetail />}
    </div>
  );
};

export default App;