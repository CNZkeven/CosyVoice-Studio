// Streaming PCM player: AudioWorklet ring buffer at the model sample rate.
export class StreamPlayer {
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private sampleRate = 24000;
  private startedAt = 0;
  receivedSamples = 0;
  chunks: { rms: number }[] = [];

  async ensure(sampleRate: number): Promise<void> {
    this.sampleRate = sampleRate;
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate });
      await this.ctx.audioWorklet.addModule('./pcm-worklet.js');
      this.node = new AudioWorkletNode(this.ctx, 'pcm-player', { outputChannelCount: [1] });
      this.node.connect(this.ctx.destination);
    }
    // do not await: without user activation the promise may never settle;
    // a real user click has activation and the context runs immediately
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => { /* retried on next push */ });
  }

  clear(): void {
    this.receivedSamples = 0;
    this.chunks = [];
    this.startedAt = 0;
    this.node?.port.postMessage({ type: 'clear' });
  }

  push(pcm: Int16Array): void {
    if (!this.node || !this.ctx) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => { /* keep queueing */ });
    const f = new Float32Array(pcm.length);
    let sum = 0;
    for (let i = 0; i < pcm.length; i++) {
      f[i] = pcm[i] / 32768;
      sum += f[i] * f[i];
    }
    const rms = Math.sqrt(sum / Math.max(1, pcm.length));
    this.chunks.push({ rms });
    this.node.port.postMessage({ pcm: f }, [f.buffer]);
    if (this.startedAt === 0) this.startedAt = this.ctx.currentTime;
    this.receivedSamples += pcm.length;
  }

  // seconds of audio received so far
  get receivedSec(): number {
    return this.receivedSamples / this.sampleRate;
  }

  // seconds of audio actually played (estimate)
  get playedSec(): number {
    if (!this.ctx || this.startedAt === 0) return 0;
    return Math.min(this.receivedSec, this.ctx.currentTime - this.startedAt + 0.05);
  }

  get done(): boolean {
    return this.playedSec >= this.receivedSec - 0.06 && this.receivedSamples > 0;
  }

  pause(): void { this.ctx?.suspend(); }
  async resume(): Promise<void> { await this.ctx?.resume(); }
  get paused(): boolean { return this.ctx?.state === 'suspended'; }
}
