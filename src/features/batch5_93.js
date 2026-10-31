// Feature 93: feat: add websocket-based real-time updates
export const WebSocketClient = {
  socket: null,
  connect: (url) => {
    CursorSync.socket = new WebSocket(url);
    CursorSync.socket.onopen = () => console.log('Connected');
    CursorSync.socket.onmessage = (event) => {
      const data = JSON.parse(event.data);
      CursorSync.setCursor(data.peerId, data.position);
    };
  },
  disconnect: () => {
    if (CursorSync.socket) {
      CursorSync.socket.close();
      CursorSync.socket = null;
    }
  }
};