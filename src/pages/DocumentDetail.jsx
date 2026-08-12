import { useState, useEffect, useParams } from 'react';
import { fetchDocuments } from '../lib/documentsApi';

const DocumentDetail = () => {
  const { id } = useParams();
  const [document, setDocument] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchDocuments().then((docs) => {
      const found = docs.find((d) => d.id === id);
      if (found) setDocument(found);
      setLoading(false);
    });
  }, [id]);

  if (loading) {
    return <div>Loading document...</div>;
  }

  return (
    <div>
      <h1>{document?.name}</h1>
      <p>{document?.content}</p>
    </div>
  );
};

export default DocumentDetail;