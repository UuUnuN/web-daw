import type { Note } from '../types';
import { uid } from '../utils/misc';

interface OpenNote {
  start: number;
  velocity: number;
}

interface TakeResult {
  trackId: string;
  originBeat: number;
  notes: Note[];
}

let active = false;
let trackId: string | null = null;
let originBeat = 0;
const open = new Map<number, OpenNote>();
let collected: { pitch: number; start: number; length: number; velocity: number }[] = [];

export function beginMidiTake(track: string, beat: number) {
  active = true;
  trackId = track;
  originBeat = beat;
  open.clear();
  collected = [];
}

export function isMidiTaking(): boolean {
  return active;
}

export function midiTakeTrack(): string | null {
  return trackId;
}

export function liveNote(
  playingTrack: string | null,
  pitch: number,
  velocity: number,
  on: boolean,
  beat: number
) {
  if (!active || !trackId) return;
  if (playingTrack && playingTrack !== trackId) return;
  const rel = Math.max(0, beat - originBeat);
  if (on) {
    if (!open.has(pitch)) open.set(pitch, { start: rel, velocity });
  } else {
    const started = open.get(pitch);
    if (started) {
      open.delete(pitch);
      const length = Math.max(0.08, rel - started.start);
      collected.push({ pitch, start: started.start, length, velocity: started.velocity });
    }
  }
}

export function endMidiTake(endBeat: number): TakeResult | null {
  if (!active || !trackId) {
    active = false;
    return null;
  }
  const relEnd = Math.max(0, endBeat - originBeat);
  for (const [pitch, started] of open) {
    const length = Math.max(0.08, relEnd - started.start);
    collected.push({ pitch, start: started.start, length, velocity: started.velocity });
  }
  open.clear();
  const notes: Note[] = collected
    .filter((n) => n.length > 0.02)
    .sort((a, b) => a.start - b.start)
    .map((n) => ({
      id: uid('note'),
      pitch: n.pitch,
      start: n.start,
      length: n.length,
      velocity: Math.max(1, Math.min(127, Math.round(n.velocity)))
    }));
  const result = { trackId, originBeat, notes };
  active = false;
  trackId = null;
  collected = [];
  return notes.length > 0 ? result : null;
}

export function cancelMidiTake() {
  active = false;
  trackId = null;
  open.clear();
  collected = [];
}
