import { useState, useEffect } from 'react';
import { fetchDocuments, listDocuments } from '../lib/documentsApi';

const Documents = () => {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    listDocuments().then((data) => {
      setDocuments(data.documents || []);
      setLoading(false);
    });
  }, []);

  if (loading) {
    return <div>Loading documents...</div>;
  }

  return (
    <div>
      <h1>Documents</h1>
      <ul>
        {documents.map((doc) => (
          <li key={doc.id}>{doc.name}</li>
        ))}
      </ul>
    </div>
  );
};

export default Documents;