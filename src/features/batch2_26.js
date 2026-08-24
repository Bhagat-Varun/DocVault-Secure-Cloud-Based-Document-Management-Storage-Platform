// Feature 26: document versioning system
export class DocumentVersion {
  constructor(id, content, timestamp) {
    this.id = id;
    this.content = content;
    this.timestamp = timestamp;
  }
  
  toJSON() {
    return {
      id: this.id,
      content: this.content,
      timestamp: this.timestamp
    };
  }
}