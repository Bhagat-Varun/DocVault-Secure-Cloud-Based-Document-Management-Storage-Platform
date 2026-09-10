// Feature 43: feat: add drag-and-drop document upload
const DragDropHandler = ({
  onFileDrop,
  acceptedTypes = ['application/pdf', 'image/*']
}) => {
  const handleDrop = (event) => {
    event.preventDefault();
    const files = event.dataTransfer.files;
    const validFiles = Array.from(files).filter(
      (file) => acceptedTypes.some(type => type === '*' || file.type.match(type))
    );
    validFiles.forEach(onFileDrop);
  };

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      style={{ border: '2px dashed', padding: '20px', textAlign: 'center' }}
    >
      <p>Drag & Drop Files Here</p>
    </div>
  );
};