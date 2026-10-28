import type { Project } from '../types';
import { ProjectGraph, readPeak } from './graph';
import { scheduleWindow } from './schedule';
import { INSTRUMENTS, type VoiceHandle } from './instruments';
import { clamp } from '../utils/misc';
import { barLengthBeats } from '../utils/music';

const LOOKAHEAD = 0.2;
const TICK_MS = 25;
const WINDOW_BEATS = 0.5;

function fallbackProject(): Project {
  return {
    version: 1,
    id: 'engine',
    name: 'Engine',
    bpm: 120,
    timeSigNum: 4,
    timeSigDen: 4,
    tracks: [],
    master: { volume: 0.85, effects: [] },
    loop: { enabled: false, start: 0, end: 16 },
    lengthBars: 32,
    createdAt: 0,
    updatedAt: 0
  };
}

class AudioEngine {
  ctx: AudioContext | null = null;
  graph: ProjectGraph | null = null;
  project: Project | null = null;
  playing = false;
  recording = false;
  playhead = 0;
  metronome = { enabled: false, gain: 0.6 };
  private schedBeat = 0;
  private schedTime = 0;
  private anchors: { time: number; beat: number }[] = [];
  private timer: number | null = null;
  private voices: VoiceHandle[] = [];
  private listeners = new Set<() => void>();
  private lastBpm = 120;

  async ensure(project?: Project): Promise<AudioContext> {
    if (project) this.project = project;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) throw new Error('当前浏览器不支持 Web Audio API');
      this.ctx = new Ctor({ latencyHint: 'interactive' });
      this.graph = new ProjectGraph(this.ctx, this.project ?? fallbackProject());
      this.lastBpm = this.project?.bpm ?? 120;
      this.playhead = 0;
    }
    if (this.graph && this.project) this.graph.update(this.project);
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    return this.ctx;
  }

  get initialized(): boolean {
    return !!this.ctx;
  }

  get contextState(): string {
    return this.ctx?.state ?? 'uninitialized';
  }

  setProject(p: Project) {
    const bpmChanged = this.lastBpm !== p.bpm;
    this.project = p;
    this.lastBpm = p.bpm;
    this.graph?.update(p);
    if (bpmChanged && this.playing) {
      this.restartScheduling(this.resolvePosition());
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  setRecording(v: boolean) {
    this.recording = v;
    this.emit();
  }

  setMetronome(enabled: boolean, gain: number) {
    this.metronome.enabled = enabled;
    this.metronome.gain = gain;
  }

  private projectEnd(): number {
    const p = this.project;
    if (!p) return 64;
    let end = 0;
    for (const t of p.tracks) for (const c of t.clips) end = Math.max(end, c.start + c.length);
    return Math.max(end + 4, p.lengthBars * barLengthBeats(p.timeSigNum, p.timeSigDen));
  }

  async play(fromBeat?: number) {
    const p = this.project;
    if (!p) return;
    await this.ensure(p);
    if (!this.ctx) return;
    if (this.playing) {
      await this.seek(fromBeat ?? this.playhead);
      return;
    }
    const loop = p.loop;
    const loopValid = loop.enabled && loop.end > loop.start + 0.05;
    let from = clamp(fromBeat ?? this.playhead, 0, this.projectEnd() + 64);
    if (loopValid && from >= loop.end) from = loop.start;

    this.playing = true;
    this.playhead = from;
    this.schedBeat = from;
    this.schedTime = this.ctx.currentTime + 0.08;
    this.anchors = [{ time: this.schedTime, beat: from }];
    this.voices = [];
    this.scheduleOngoing(from);
    this.tick();
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
    this.emit();
  }

  private restartScheduling(from: number) {
    if (!this.ctx || !this.playing) return;
    this.killVoices();
    const loopValid = this.project?.loop.enabled && this.project.loop.end > this.project.loop.start;
    let start = from;
    if (loopValid && this.project) {
      if (start >= this.project.loop.end) start = this.project.loop.start;
    }
    this.schedBeat = start;
    this.schedTime = this.ctx.currentTime + 0.05;
    this.anchors = [{ time: this.schedTime, beat: start }];
    this.playhead = start;
    this.scheduleOngoing(start);
    this.tick();
  }

  private scheduleOngoing(atBeat: number) {
    const p = this.project;
    const ctx = this.ctx;
    const graph = this.graph;
    if (!p || !ctx || !graph) return;
    const spb = 60 / p.bpm;
    const loop = p.loop;
    const cut = loop.enabled && loop.end > loop.start ? loop.end : Infinity;
    scheduleWindow({
      ctx,
      project: p,
      graph,
      spb,
      baseTime: this.schedTime,
      from: atBeat,
      to: atBeat + 0.0001,
      includeOngoing: true,
      ongoingOnly: true,
      cutBeat: cut,
      voices: this.voices,
      metronome: this.metronomeDest()
    });
  }

  private metronomeDest() {
    if (!this.graph) return undefined;
    return {
      enabled: this.metronome.enabled,
      gain: this.metronome.gain,
      dest: this.graph.masterIn,
      accentEvery: this.project ? barLengthBeats(this.project.timeSigNum, this.project.timeSigDen) : 4
    };
  }

  private tick() {
    const ctx = this.ctx;
    const p = this.project;
    const graph = this.graph;
    if (!ctx || !p || !graph || !this.playing) return;
    const spb = 60 / p.bpm;
    const horizon = ctx.currentTime + LOOKAHEAD;
    const loop = p.loop;
    const loopValid = loop.enabled && loop.end > loop.start + 0.05;
    const projEnd = this.projectEnd();
    let guard = 0;

    while (this.schedTime < horizon && guard++ < 64) {
      if (loopValid && this.schedBeat >= loop.end - 1e-6) {
        this.schedBeat = loop.start;
        this.anchors.push({ time: this.schedTime, beat: loop.start });
        if (this.anchors.length > 4) this.anchors = this.anchors.slice(-2);
        this.scheduleOngoing(loop.start);
      }
      if (!loopValid && this.schedBeat >= projEnd + 8) {
        this.stop();
        return;
      }
      const from = this.schedBeat;
      let to = from + WINDOW_BEATS;
      if (loopValid) to = Math.min(to, loop.end);
      const baseTime = this.schedTime;
      scheduleWindow({
        ctx,
        project: p,
        graph,
        spb,
        baseTime,
        from,
        to,
        includeOngoing: false,
        cutBeat: loopValid ? loop.end : Infinity,
        voices: this.voices,
        metronome: this.metronomeDest()
      });
      this.schedTime += (to - from) * spb;
      this.schedBeat = to;
    }

    // prune finished voice handles periodically
    if (this.voices.length > 900) this.voices = this.voices.slice(-400);
  }

  private resolvePosition(): number {
    if (!this.playing || !this.ctx || !this.project) return this.playhead;
    const now = this.ctx.currentTime;
    let idx = 0;
    for (let i = 0; i < this.anchors.length; i++) if (this.anchors[i].time <= now) idx = i;
    if (idx > 0) this.anchors = this.anchors.slice(idx);
    const a = this.anchors[0] ?? { time: now, beat: this.playhead };
    const spb = 60 / this.project.bpm;
    let beat = a.beat + Math.max(0, now - a.time) / spb;
    const loop = this.project.loop;
    if (loop.enabled && loop.end > loop.start && beat >= loop.end) {
      beat = Math.max(loop.start, loop.end - 0.0005);
    }
    if (beat < 0) beat = 0;
    return beat;
  }

  position(): number {
    return this.resolvePosition();
  }

  async seek(beat: number) {
    const target = Math.max(0, beat);
    this.playhead = target;
    if (this.playing && this.ctx) {
      this.restartScheduling(target);
    }
    this.emit();
  }

  pause() {
    if (!this.playing) return;
    const pos = this.resolvePosition();
    this.playing = false;
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.killVoices();
    this.playhead = pos;
    this.emit();
  }

  stop() {
    const pos = this.project?.loop.enabled ? this.project.loop.start : 0;
    this.playing = false;
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.killVoices();
    this.playhead = Math.max(0, pos);
    this.anchors = [];
    this.emit();
  }

  async toggle() {
    if (this.playing) this.pause();
    else await this.play();
  }

  private killVoices() {
    for (const v of this.voices) {
      try {
        v.kill();
      } catch {
        /* noop */
      }
    }
    this.voices = [];
  }

  async previewNote(
    trackId: string,
    pitch: number,
    velocity = 100,
    duration = 0.6,
    paramsOverride?: Record<string, number>
  ) {
    const p = this.project;
    if (!p) return;
    await this.ensure(p);
    if (!this.ctx || !this.graph) return;
    const track = p.tracks.find((t) => t.id === trackId);
    if (!track) return;
    this.audition(
      track.instrument,
      paramsOverride ?? track.instrumentParams,
      pitch,
      velocity / 127,
      duration
    );
  }

  async audition(
    instrumentId: string,
    params: Record<string, number>,
    pitch: number,
    velocity = 0.8,
    duration = 0.6
  ) {
    if (!this.ctx) await this.ensure();
    if (!this.ctx || !this.graph) return;
    const inst = INSTRUMENTS[instrumentId] ?? INSTRUMENTS.piano;
    try {
      inst.createVoice(this.ctx, {
        dest: this.graph.masterIn,
        when: this.ctx.currentTime + 0.015,
        duration,
        pitch,
        velocity,
        params
      });
    } catch (err) {
      console.warn('试听失败', err);
    }
  }

  getTrackPeak(trackId: string): number {
    const a = this.graph?.analyser(trackId);
    return a ? readPeak(a) : 0;
  }

  getMasterPeak(): number {
    const a = this.graph?.masterAnalyser;
    return a ? readPeak(a) : 0;
  }

  async enableAudio() {
    await this.ensure();
    return this.ctx?.state === 'running';
  }
}

export const engine = new AudioEngine();
