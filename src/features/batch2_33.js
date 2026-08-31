// Feature 33: feat: add file upload progress bar
export const UploadProgress = ({ onProgress }) => {
  const [progress, setProgress] = React.useState(0);
  
  React.useEffect(() => {
    const interval = setInterval(() => {
      setProgress((prev) => Math.min(prev + 10, 100));
    }, 500);
    
    return () => clearInterval(interval);
  }, []);
  
  if (progress === 100) {
    onProgress && onProgress(100);
    return null;
  }
  
  return (
    <div>
      <span>{progress}%</span>
      <div>
        <Meter value={progress} max={100} />
      </div>
    </div>
  );
};

const Meter = ({ value, max }) => (
  <div style={{ width: '100%', height: '20px', background: '#e2e8f0', borderRadius: '4px', overflow: 'hidden' }}>
    <div style={{ width: `${(value / max) * 100}%`, height: '100%', background: '#3b82f6' }} />
  </div>
);