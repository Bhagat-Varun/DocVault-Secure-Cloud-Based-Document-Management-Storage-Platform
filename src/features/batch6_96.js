// Feature 96: feat: add Server-Sent Events support
export const SSEClient = {
  eventSource: null,
  connect: (url) => {
    CursorSync.eventSource = new EventSource(url);
    CursorSync.eventSource.onmessage = (event) => {
      const data = JSON.parse(event.data);
      CursorSync.setCursor(data.peerId, data.position);
    };
  },
  disconnect: () => {
    if (CursorSync.eventSource) {
      CursorSync.eventSource.close();
      CursorSync.eventSource = null;
    }
  }
};