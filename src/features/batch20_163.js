// Feature 164: feat: add streaming average calculator
export const StreamingAverage = {
  state: 0,
  count: 0,
  add: function(val) {
    this.state = (this.state * this.count + val) / (this.count + 1);
    this.count++;
  },
  getAverage: function() { return this.state; }
};