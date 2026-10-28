import { engine } from './engine';

function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4'
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c;
  }
  return '';
}

export class Recorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startTime = 0;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private monitor: GainNode | null = null;
  private buffer = new Float32Array(1024);

  get active(): boolean {
    return this.recorder !== null;
  }

  async start(monitor: boolean): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前浏览器不支持麦克风录音（缺少 mediaDevices API）');
    }
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('当前浏览器不支持 MediaRecorder 录音');
    }
    const mime = pickMime();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        }
      });
    } catch (err) {
      const e = err as DOMException;
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') {
        throw new Error('麦克风权限被拒绝。请在浏览器地址栏的权限设置中允许麦克风后重试。');
      }
      if (e.name === 'NotFoundError') throw new Error('未检测到可用的麦克风设备。');
      throw new Error(`无法访问麦克风：${e.message || e.name}`);
    }
    this.stream = stream;
    const ctx = await engine.ensure();
    this.source = ctx.createMediaStreamSource(stream);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.source.connect(this.analyser);
    if (monitor) {
      this.monitor = ctx.createGain();
      this.monitor.gain.value = 0.7;
      this.source.connect(this.monitor).connect(ctx.destination);
    }
    this.chunks = [];
    try {
      this.recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch {
      this.recorder = new MediaRecorder(stream);
    }
    this.recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) this.chunks.push(ev.data);
    };
    this.recorder.start(100);
    this.startTime = performance.now();
  }

  getLevel(): number {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.buffer);
    let peak = 0;
    for (let i = 0; i < this.buffer.length; i++) peak = Math.max(peak, Math.abs(this.buffer[i]));
    return peak;
  }

  getElapsed(): number {
    return this.active ? (performance.now() - this.startTime) / 1000 : 0;
  }

  async stop(): Promise<{ blob: Blob; mime: string; duration: number }> {
    const rec = this.recorder;
    if (!rec) throw new Error('当前没有进行中的录音');
    const duration = this.getElapsed();
    const blob = await new Promise<Blob>((resolve, reject) => {
      rec.onstop = () => resolve(new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' }));
      rec.onerror = () => reject(new Error('录音过程中发生错误'));
      try {
        rec.stop();
      } catch (err) {
        reject(err as Error);
      }
    });
    this.cleanup();
    if (blob.size === 0) throw new Error('录音结果为空，请检查麦克风输入');
    return { blob, mime: rec.mimeType || 'audio/webm', duration };
  }

  cancel() {
    try {
      this.recorder?.stop();
    } catch {
      /* noop */
    }
    this.cleanup();
  }

  private cleanup() {
    this.recorder = null;
    this.chunks = [];
    this.source?.disconnect();
    this.analyser?.disconnect();
    this.monitor?.disconnect();
    this.source = null;
    this.analyser = null;
    this.monitor = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}

export const recorder = new Recorder();
