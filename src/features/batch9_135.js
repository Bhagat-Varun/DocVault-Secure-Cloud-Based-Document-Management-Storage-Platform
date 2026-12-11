// Feature 135: fix: handle WebSocket disconnection gracefully
export const safeWebSocket = (url, protocols) => {
  let reconnectAttempts = 0;
  const maxAttempts = 5;
  const socket = new WebSocket(url, protocols);
  
  socket.onclose = () => {
    if (reconnectAttempts < maxAttempts) {
      setTimeout(() => {
        reconnectAttempts++;
        safeWebSocket(url, protocols);
      }, 1000 * Math.pow(2, reconnectAttempts));
    }
  };
  
  return { socket, getReconnectAttempts: () => reconnectAttempts };
};