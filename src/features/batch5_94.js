// Feature 94: fix: handle WebSocket reconnection
export const ReconnectingWebSocket = class extends WebSocket {
  constructor(url, protocols) {
    super(url, protocols);
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 10;
    this.reconnectDelay = 1000;
  }
  
  get connected() {
    return this.readyState === WebSocket.OPEN;
  }
  
  onmessage(callback) {
    this.addEventListener('message', callback);
  }
  
  onerror(callback) {
    this.addEventListener('error', callback);
  }
  
  onclose(callback) {
    this.addEventListener('close', () => {
      if (this.reconnectAttempts < this.maxReconnectAttempts) {
        setTimeout(() => {
          this.reconnectAttempts++;
          this.connect(this.url, this.protocols);
        }, this.reconnectDelay);
        if (callback) callback();
      }
    });
    if (callback) callback();
  }
};