import type { AudioClip, Clip, MidiClip, Project } from '../types';
import { getBuffer, getReversedBuffer } from './assets';
import type { ProjectGraph } from './graph';
import { INSTRUMENTS, type VoiceHandle } from './instruments';

export interface ScheduledNote {
  start: number;
  length: number;
  pitch: number;
  velocity: number;
}

/** Expand a MIDI clip's notes (handles loop tiling) into absolute timeline positions. */
export function collectNotes(clip: MidiClip): ScheduledNote[] {
  const notes = clip.notes;
  if (notes.length === 0) return [];
  let contentLen = 0;
  for (const n of notes) contentLen = Math.max(contentLen, n.start + n.length);
  const pattern = Math.max(0.0625, contentLen);
  const tiles = clip.loop ? Math.ceil(clip.length / pattern) + 1 : 1;
  const out: ScheduledNote[] = [];
  for (let k = 0; k < tiles; k++) {
    const base = k * pattern;
    if (base >= clip.length) break;
    for (const n of notes) {
      const relStart = base + n.start - clip.offset;
      if (relStart < 0) continue;
      if (relStart >= clip.length) continue;
      const abs = clip.start + relStart;
      const len = Math.min(n.length, clip.start + clip.length - abs);
      if (len <= 0.001) continue;
      out.push({ start: abs, length: len, pitch: n.pitch, velocity: n.velocity });
    }
  }
  return out;
}

export function clipEnd(clip: Clip): number {
  return clip.start + clip.length;
}

interface AudioStartOptions {
  ctx: BaseAudioContext;
  graph: ProjectGraph;
  clip: AudioClip;
  trackId: string;
  when: number;
  offsetSec: number;
  durationSec: number;
  spb: number;
  voices: VoiceHandle[];
}

function scheduleAudioSource(o: AudioStartOptions): VoiceHandle | null {
  const { ctx, graph, clip } = o;
  const input = graph.trackInput(o.trackId);
  if (!input) return null;
  let buffer = getBuffer(clip.assetId);
  if (!buffer) return null;
  if (clip.reverse) buffer = getReversedBuffer(ctx, clip.assetId) ?? buffer;
  if (!buffer) return null;

  const offset = clip.reverse
    ? Math.max(0, Math.min(buffer.duration - 0.005, buffer.duration - o.offsetSec - o.durationSec))
    : Math.max(0, Math.min(buffer.duration - 0.005, o.offsetSec));

  let duration = o.durationSec;
  if (duration <= 0.005) return null;

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const loop = clip.loop;
  if (loop) {
    src.loop = true;
    src.loopStart = offset;
    src.loopEnd = buffer.duration;
    duration = o.durationSec;
  } else {
    duration = Math.min(duration, Math.max(0.005, buffer.duration - offset));
  }

  const gain = ctx.createGain();
  const pan = ctx.createStereoPanner();
  pan.pan.value = clip.pan;
  const baseGain = Math.max(0, clip.gain);
  const t0 = o.when;
  const fadeIn = Math.max(0.002, clip.fadeIn);
  const fadeOut = Math.max(0.002, clip.fadeOut);
  gain.gain.setValueAtTime(clip.fadeIn > 0 ? 0.0001 : baseGain, t0);
  if (clip.fadeIn > 0) {
    gain.gain.linearRampToValueAtTime(baseGain, t0 + Math.min(fadeIn, duration * 0.9));
  }
  if (clip.fadeOut > 0) {
    const fo = Math.min(fadeOut, duration * 0.9);
    gain.gain.setValueAtTime(baseGain, Math.max(t0, t0 + duration - fo));
    gain.gain.linearRampToValueAtTime(0.0001, t0 + duration);
  }
  src.connect(gain).connect(pan).connect(input);
  src.start(t0, offset, duration + 0.02);
  const stopAt = t0 + duration + 0.03;
  src.stop(stopAt);

  const handle: VoiceHandle = {
    kill: () => {
      const now = ctx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setTargetAtTime(0, now, 0.005);
        src.stop(now + 0.04);
      } catch {
        /* already stopped */
      }
    }
  };
  o.voices.push(handle);
  return handle;
}

export interface ScheduleWindowOptions {
  ctx: BaseAudioContext;
  project: Project;
  graph: ProjectGraph;
  spb: number;
  /** ctx time that corresponds to `from` */
  baseTime: number;
  from: number;
  to: number;
  /** include clips/notes that started before `from` but are still sounding */
  includeOngoing: boolean;
  /** only schedule events that already started before `from` (resume pass) */
  ongoingOnly?: boolean;
  /** do not schedule anything past this project beat */
  cutBeat: number;
  voices: VoiceHandle[];
  metronome?: { enabled: boolean; gain: number; dest: AudioNode | null; accentEvery: number };
}

/** Schedules all audio + MIDI events that begin inside [from, to). */
export function scheduleWindow(o: ScheduleWindowOptions) {
  const { ctx, project, graph, from, to, baseTime, spb } = o;
  if (to <= from && !o.includeOngoing) return;
  const soloActive = project.tracks.some((t) => t.solo);

  for (const track of project.tracks) {
    if (track.mute) continue;
    if (soloActive && !track.solo) continue;
    const instrument = INSTRUMENTS[track.instrument] ?? INSTRUMENTS.piano;

    for (const clip of track.clips) {
      if (clip.muted) continue;
      if (clip.start >= o.cutBeat) continue;
      const cEnd = Math.min(clipEnd(clip), o.cutBeat);
      if (cEnd <= from) continue;
      if (clip.start >= to) continue;
      if (o.ongoingOnly && clip.start >= from) continue;

      if (clip.kind === 'audio') {
        let startBeat = clip.start;
        let offsetShiftBeats = 0;
        if (clip.start < from) {
          if (!o.includeOngoing) continue;
          startBeat = from;
          offsetShiftBeats = from - clip.start;
        }
        if (startBeat >= to) continue;
        const durBeats = cEnd - startBeat;
        if (durBeats <= 0.001) continue;
        const when = baseTime + (startBeat - from) * spb;
        scheduleAudioSource({
          ctx,
          graph,
          clip,
          trackId: track.id,
          when,
          offsetSec: clip.offset + offsetShiftBeats * spb,
          durationSec: durBeats * spb,
          spb,
          voices: o.voices
        });
      } else {
        for (const note of collectNotes(clip)) {
          const nEnd = Math.min(note.start + note.length, cEnd);
          if (nEnd <= from + 0.0001) continue;
          if (note.start >= to) continue;
          let start = note.start;
          if (note.start < from) {
            if (!o.includeOngoing) continue;
            start = from;
          } else if (o.ongoingOnly) {
            continue;
          }
          if (start >= to) continue;
          const dur = nEnd - start;
          if (dur <= 0.002) continue;
          const when = baseTime + (start - from) * spb;
          if (when < ctx.currentTime - (ctx instanceof AudioContext ? 0.01 : 999)) continue;
          try {
            const handle = instrument.createVoice(ctx, {
              dest: graph.trackInput(track.id) ?? ctx.destination,
              when,
              duration: dur * spb,
              pitch: note.pitch,
              velocity: Math.max(0.05, Math.min(1, note.velocity / 127)),
              params: track.instrumentParams ?? {}
            });
            o.voices.push(handle);
          } catch (err) {
            console.warn('音符调度失败', err);
          }
        }
      }
    }
  }

  if (o.metronome?.enabled && o.metronome.dest && !o.ongoingOnly) {
    const startBeat = Math.ceil(from - 0.00001);
    for (let b = startBeat; b < to; b += 1) {
      if (b < 0) continue;
      const when = baseTime + (b - from) * spb;
      if (when < ctx.currentTime) continue;
      const accent = Math.abs(b % o.metronome.accentEvery) < 0.0001;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = accent ? 1760 : 1180;
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime((accent ? 0.2 : 0.11) * o.metronome.gain, when + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
      osc.connect(g).connect(o.metronome.dest);
      osc.start(when);
      osc.stop(when + 0.07);
    }
  }
}
