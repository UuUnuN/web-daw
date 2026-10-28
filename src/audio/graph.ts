import type { EffectInstance, Project, Track } from '../types';
import { EFFECTS, type EffectRuntime } from './effects';

interface ChainEntry {
  id: string;
  type: string;
  runtime: EffectRuntime;
}

export interface ChannelRuntime {
  trackId: string;
  input: GainNode;
  chainOut: GainNode;
  panner: StereoPannerNode;
  volume: GainNode;
  analyser: AnalyserNode;
  entries: ChainEntry[];
  signature: string;
}

function chainSignature(effects: EffectInstance[]): string {
  return effects.map((e) => `${e.id}:${e.type}:${e.enabled ? 1 : 0}`).join('|');
}

function buildChain(
  ctx: BaseAudioContext,
  input: AudioNode,
  output: AudioNode,
  effects: EffectInstance[]
): ChainEntry[] {
  const entries: ChainEntry[] = [];
  const usable = effects.filter((e) => e.enabled && EFFECTS[e.type]);
  if (usable.length === 0) {
    input.connect(output);
    return entries;
  }
  let prev: AudioNode = input;
  for (const fx of usable) {
    try {
      const runtime = EFFECTS[fx.type].create(ctx);
      for (const [k, v] of Object.entries(fx.params)) runtime.setParam(k, v);
      prev.connect(runtime.input);
      prev = runtime.output;
      entries.push({ id: fx.id, type: fx.type, runtime });
    } catch (err) {
      console.warn('效果器创建失败', fx.type, err);
    }
  }
  prev.connect(output);
  return entries;
}

function disposeEntries(entries: ChainEntry[]) {
  for (const e of entries) {
    try {
      e.runtime.dispose();
    } catch {
      /* noop */
    }
  }
}

/**
 * Builds the realtime/offline mixing graph:
 * track input -> effect chain -> pan -> volume -> analyser -> master
 * master -> master effects -> volume -> limiter -> destination
 */
export class ProjectGraph {
  readonly ctx: BaseAudioContext;
  readonly masterIn: GainNode;
  readonly masterVolume: GainNode;
  readonly masterAnalyser: AnalyserNode;
  readonly limiter: DynamicsCompressorNode;
  readonly channels = new Map<string, ChannelRuntime>();
  private masterEntries: ChainEntry[] = [];
  private masterSignature = '';
  private masterChainOut: GainNode;
  private disposed = false;

  constructor(ctx: BaseAudioContext, project: Project) {
    this.ctx = ctx;
    this.masterIn = ctx.createGain();
    this.masterIn.gain.value = 0.9;
    this.masterChainOut = ctx.createGain();
    this.masterVolume = ctx.createGain();
    this.masterAnalyser = ctx.createAnalyser();
    this.masterAnalyser.fftSize = 1024;
    this.masterAnalyser.smoothingTimeConstant = 0.2;
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.ratio.value = 20;
    this.limiter.knee.value = 0;
    this.limiter.attack.value = 0.001;
    this.limiter.release.value = 0.12;
    this.limiter.threshold.value = -1;

    this.masterIn.connect(this.masterChainOut);
    this.masterChainOut.connect(this.masterVolume);
    this.masterVolume.connect(this.limiter);
    this.limiter.connect(this.masterAnalyser);
    this.masterAnalyser.connect(ctx.destination);
    this.applyMaster(project);
  }

  private applyMaster(project: Project) {
    const sig = chainSignature(project.master.effects);
    if (sig !== this.masterSignature) {
      this.masterIn.disconnect();
      disposeEntries(this.masterEntries);
      this.masterEntries = buildChain(this.ctx, this.masterIn, this.masterChainOut, project.master.effects);
      this.masterSignature = sig;
    } else {
      for (const fx of project.master.effects) {
        const entry = this.masterEntries.find((e) => e.id === fx.id);
        if (!entry) continue;
        for (const [k, v] of Object.entries(fx.params)) entry.runtime.setParam(k, v);
      }
    }
    const target = Math.max(0, project.master.volume);
    this.masterVolume.gain.setTargetAtTime(target, this.ctx.currentTime, 0.02);
  }

  private createChannel(track: Track): ChannelRuntime {
    const ctx = this.ctx;
    const input = ctx.createGain();
    const chainOut = ctx.createGain();
    const panner = ctx.createStereoPanner();
    const volume = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.25;
    panner.connect(volume);
    volume.connect(analyser);
    analyser.connect(this.masterIn);
    panner.pan.value = track.pan;
    volume.gain.value = track.volume;
    const entries = buildChain(ctx, input, chainOut, track.effects);
    chainOut.connect(panner);
    return {
      trackId: track.id,
      input,
      chainOut,
      panner,
      volume,
      analyser,
      entries,
      signature: chainSignature(track.effects)
    };
  }

  private disposeChannel(ch: ChannelRuntime) {
    disposeEntries(ch.entries);
    for (const n of [ch.input, ch.chainOut, ch.panner, ch.volume, ch.analyser]) {
      try {
        n.disconnect();
      } catch {
        /* noop */
      }
    }
  }

  update(project: Project) {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    const soloActive = project.tracks.some((t) => t.solo);
    const seen = new Set<string>();

    for (const track of project.tracks) {
      seen.add(track.id);
      let ch = this.channels.get(track.id);
      if (!ch) {
        ch = this.createChannel(track);
        this.channels.set(track.id, ch);
      } else {
        const sig = chainSignature(track.effects);
        if (sig !== ch.signature) {
          ch.input.disconnect();
          disposeEntries(ch.entries);
          ch.entries = buildChain(this.ctx, ch.input, ch.chainOut, track.effects);
          ch.signature = sig;
          ch.chainOut.disconnect();
          ch.chainOut.connect(ch.panner);
        } else {
          for (const fx of track.effects) {
            const entry = ch.entries.find((e) => e.id === fx.id);
            if (!entry) continue;
            for (const [k, v] of Object.entries(fx.params)) entry.runtime.setParam(k, v);
          }
        }
        ch.panner.pan.setTargetAtTime(track.type === 'drum' ? track.pan : track.pan, now, 0.015);
        const effective = track.mute || (soloActive && !track.solo) ? 0 : Math.max(0, track.volume);
        ch.volume.gain.setTargetAtTime(effective, now, 0.015);
      }
      const effective = track.mute || (soloActive && !track.solo) ? 0 : Math.max(0, track.volume);
      ch.volume.gain.setTargetAtTime(effective, now, 0.015);
      ch.panner.pan.setTargetAtTime(track.pan, now, 0.015);
    }

    for (const [id, ch] of Array.from(this.channels)) {
      if (!seen.has(id)) {
        this.disposeChannel(ch);
        this.channels.delete(id);
      }
    }
    this.applyMaster(project);
  }

  trackInput(trackId: string): AudioNode | null {
    return this.channels.get(trackId)?.input ?? null;
  }

  analyser(trackId: string): AnalyserNode | null {
    return this.channels.get(trackId)?.analyser ?? null;
  }

  dispose() {
    this.disposed = true;
    for (const ch of this.channels.values()) this.disposeChannel(ch);
    this.channels.clear();
    disposeEntries(this.masterEntries);
    this.masterEntries = [];
    for (const n of [
      this.masterIn,
      this.masterChainOut,
      this.masterVolume,
      this.limiter,
      this.masterAnalyser
    ]) {
      try {
        n.disconnect();
      } catch {
        /* noop */
      }
    }
  }
}

export function readPeak(analyser: AnalyserNode): number {
  const data = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(data);
  let peak = 0;
  let rms = 0;
  for (let i = 0; i < data.length; i++) {
    const v = Math.abs(data[i]);
    if (v > peak) peak = v;
    rms += data[i] * data[i];
  }
  rms = Math.sqrt(rms / data.length);
  return Math.max(peak, rms * 1.4);
}
