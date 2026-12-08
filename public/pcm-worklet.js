class PcmPlayerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.offset = 0;
    this.port.onmessage = (e) => {
      if (e.data.type === 'clear') {
        this.queue = [];
        this.offset = 0;
      } else if (e.data.pcm) {
        this.queue.push(e.data.pcm);
        if (this.queue.length > 64) this.queue.splice(0, this.queue.length - 64);
      }
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0][0];
    out.fill(0);
    let i = 0;
    while (i < out.length && this.queue.length > 0) {
      const buf = this.queue[0];
      const n = Math.min(buf.length - this.offset, out.length - i);
      out.set(buf.subarray(this.offset, this.offset + n), i);
      i += n;
      this.offset += n;
      if (this.offset >= buf.length) {
        this.queue.shift();
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor('pcm-player', PcmPlayerProcessor);
