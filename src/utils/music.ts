const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function noteName(pitch: number): string {
  const n = ((pitch % 12) + 12) % 12;
  const oct = Math.floor(pitch / 12) - 1;
  return `${NOTE_NAMES[n]}${oct}`;
}

export function isBlackKey(pitch: number): boolean {
  const n = ((pitch % 12) + 12) % 12;
  return [1, 3, 6, 8, 10].includes(n);
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** beats -> seconds at constant bpm */
export function beatsToSeconds(beats: number, bpm: number): number {
  return (beats * 60) / bpm;
}

export function secondsToBeats(seconds: number, bpm: number): number {
  return (seconds * bpm) / 60;
}

export function formatBarsBeatsTicks(beats: number, barLen: number): string {
  const safe = Math.max(0, beats);
  const len = Math.max(0.25, barLen);
  const bar = Math.floor(safe / len) + 1;
  const beat = Math.floor(safe % len) + 1;
  const tick = Math.floor(((safe % 1) * 1000) / 1);
  return `${bar}.${beat}.${String(tick).padStart(3, '0')}`;
}

/** Length of one bar in quarter-note beats (6/8 -> 3). */
export function barLengthBeats(num: number, den: number): number {
  return (num * 4) / Math.max(1, den);
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  const ms = Math.floor((s % 1) * 1000);
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function snapBeats(value: number, grid: number): number {
  if (grid <= 0) return Math.round(value * 1000) / 1000;
  return Math.round(value / grid) * grid;
}

export function snapFloor(value: number, grid: number): number {
  if (grid <= 0) return value;
  return Math.floor(value / grid) * grid;
}

export const SCALES: Record<string, number[]> = {
  大调: [0, 2, 4, 5, 7, 9, 11],
  小调: [0, 2, 3, 5, 7, 8, 10],
  和声小调: [0, 2, 3, 5, 7, 8, 11],
  多利亚: [0, 2, 3, 5, 7, 9, 10],
  五声音阶: [0, 2, 4, 7, 9],
  小调五声: [0, 3, 5, 7, 10],
  布鲁斯: [0, 3, 5, 6, 7, 10],
  半音阶: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
};

export function scalePitchClasses(root: number, scale: string): Set<number> {
  const steps = SCALES[scale] ?? SCALES['大调'];
  const set = new Set<number>();
  for (let oct = 0; oct < 11; oct++) {
    for (const s of steps) set.add((root + oct * 12 + s) % 12);
  }
  return set;
}
