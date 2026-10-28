import {
  DEFAULT_TRACK_HEIGHT,
  TRACK_COLORS,
  type AudioClip,
  type Clip,
  type EffectInstance,
  type EffectType,
  type MidiClip,
  type Note,
  type Project,
  type Track,
  type TrackType
} from '../types';
import { effectDefaultParams, EFFECTS } from '../audio/effects';
import { INSTRUMENTS, DRUM_LANES, instrumentDefaultParams } from '../audio/instruments';
import { uid } from '../utils/misc';
import { barLengthBeats } from '../utils/music';

export function makeEffect(type: EffectType, overrides?: Record<string, number>): EffectInstance {
  return {
    id: uid('fx'),
    type,
    enabled: true,
    params: { ...effectDefaultParams(type), ...(overrides ?? {}) }
  };
}

export function makeNote(pitch: number, start: number, length: number, velocity = 100): Note {
  return { id: uid('note'), pitch, start, length, velocity };
}

export function makeTrack(type: TrackType, opts: Partial<Track> = {}, index = 0): Track {
  const instrument = opts.instrument ?? (type === 'drum' ? 'drums' : 'piano');
  return {
    id: opts.id ?? uid('trk'),
    name:
      opts.name ??
      (type === 'audio' ? `音频 ${index + 1}` : type === 'drum' ? `鼓组 ${index + 1}` : `乐器 ${index + 1}`),
    type,
    color: opts.color ?? TRACK_COLORS[index % TRACK_COLORS.length],
    volume: opts.volume ?? 0.8,
    pan: opts.pan ?? 0,
    mute: false,
    solo: false,
    armed: false,
    height: opts.height ?? DEFAULT_TRACK_HEIGHT,
    instrument,
    instrumentParams: { ...instrumentDefaultParams(instrument), ...(opts.instrumentParams ?? {}) },
    output: opts.output ?? 'master',
    effects: opts.effects ?? [],
    clips: opts.clips ?? []
  };
}

export function makeMidiClip(
  name: string,
  start: number,
  length: number,
  notes: Note[] = [],
  opts: Partial<MidiClip> = {}
): MidiClip {
  return {
    id: opts.id ?? uid('clip'),
    kind: 'midi',
    name,
    start,
    length,
    offset: 0,
    loop: false,
    muted: false,
    notes,
    ...opts
  };
}

export function makeAudioClip(
  name: string,
  assetId: string,
  start: number,
  length: number,
  opts: Partial<AudioClip> = {}
): AudioClip {
  return {
    id: opts.id ?? uid('clip'),
    kind: 'audio',
    name,
    start,
    length,
    offset: 0,
    loop: false,
    muted: false,
    assetId,
    gain: 1,
    pan: 0,
    fadeIn: 0.005,
    fadeOut: 0.01,
    reverse: false,
    ...opts
  };
}

export const PROJECT_VERSION = 1;

export function createEmptyProject(name = 'Untitled Project'): Project {
  const now = Date.now();
  return {
    version: PROJECT_VERSION,
    id: uid('proj'),
    name,
    bpm: 120,
    timeSigNum: 4,
    timeSigDen: 4,
    tracks: [
      makeTrack('instrument', { name: '钢琴', instrument: 'piano' }, 0),
      makeTrack('drum', { name: '鼓组', instrument: 'drums' }, 1)
    ],
    master: { volume: 0.85, effects: [makeEffect('limiter')] },
    loop: { enabled: false, start: 0, end: 16 },
    lengthBars: 32,
    createdAt: now,
    updatedAt: now
  };
}

/* ------------------------------- drum presets ------------------------------ */

export interface DrumPreset {
  id: string;
  name: string;
  description: string;
  steps: number;
  /** lane key -> 16 velocities (0 = off) */
  lanes: Record<string, number[]>;
}

const v = (pattern: string, vel = 105): number[] =>
  pattern
    .replace(/\s/g, '')
    .split('')
    .slice(0, 16)
    .map((c) => (c === 'x' ? vel : c === 'o' ? Math.round(vel * 0.65) : 0));

export const DRUM_PRESETS: DrumPreset[] = [
  {
    id: 'basic',
    name: '基础四拍',
    description: 'Kick 四拍 + Snare 2/4 拍 + 反拍 Hi-Hat',
    steps: 16,
    lanes: {
      kick: v('x...x...x...x...'),
      snare: v('....x.......x...', 110),
      hat: v('..o...o...o...o.', 80),
      clap: v('................')
    }
  },
  {
    id: 'house',
    name: 'House',
    description: '四踩底鼓、开镲反拍',
    steps: 16,
    lanes: {
      kick: v('x...x...x...x...'),
      clap: v('....x.......x...', 100),
      hat: v('..x...x...x...x.', 70),
      openhat: v('....x.......x...', 85)
    }
  },
  {
    id: 'breaks',
    name: 'Breakbeat',
    description: '切分底鼓与军鼓碎拍',
    steps: 16,
    lanes: {
      kick: v('x.....x...x.....'),
      snare: v('....x..x..x..x..', 105),
      hat: v('.o.o.o.o.o.o.o.o', 65),
      rim: v('..............o.', 60)
    }
  },
  {
    id: 'trap',
    name: 'Trap',
    description: '808 滚奏与快速踩镲',
    steps: 16,
    lanes: {
      kick: v('x.......x..x....'),
      snare: v('........x.......', 115),
      hat: v('o.o.o.o.o.o.oooo', 60),
      clap: v('........x.......', 95)
    }
  },
  {
    id: 'techno',
    name: 'Techno',
    description: '稳定四拍与 16 分踩镲',
    steps: 16,
    lanes: {
      kick: v('x...x...x...x...'),
      clap: v('....x.......x...', 90),
      hat: v('oxoxoxoxoxoxoxox', 55),
      perc: v('...o....o.......', 60)
    }
  }
];

const STEP_BEATS = 0.25; // 16 steps = 1 bar in 4/4

export function patternToNotes(preset: DrumPreset, bars = 1, beatsPerBar = 4): Note[] {
  const notes: Note[] = [];
  const step = beatsPerBar / 16;
  for (let bar = 0; bar < bars; bar++) {
    for (const [laneKey, steps] of Object.entries(preset.lanes)) {
      const lane = DRUM_LANES.find((l) => l.key === laneKey);
      if (!lane) continue;
      steps.forEach((vel, i) => {
        if (vel > 0) {
          notes.push(
            makeNote(lane.pitch, bar * beatsPerBar + i * step, step, Math.min(127, vel))
          );
        }
      });
    }
  }
  return notes;
}

export function createDrumClipFromPreset(
  preset: DrumPreset,
  startBeat: number,
  bars = 1,
  beatsPerBar = 4,
  name?: string
): MidiClip {
  return makeMidiClip(
    name ?? preset.name,
    startBeat,
    bars * beatsPerBar,
    patternToNotes(preset, bars, beatsPerBar)
  );
}

/** Legacy Synthwave demo used as the default example project. */
export function createNeonNightsDemo(): Project {
  const now = Date.now();
  const drums = makeTrack(
    'drum',
    {
      name: 'Drums',
      color: '#ff6b8b',
      instrument: 'drums',
      instrumentParams: { kit: 1, tune: 0 },
      volume: 0.82
    },
    0
  );
  drums.effects = [
    makeEffect('eq', { low: 3, midFreq: 420, midGain: -2.5, midQ: 1.4, high: 3 }),
    makeEffect('compressor', { threshold: -16, ratio: 4, attack: 0.025, release: 0.14, knee: 4, makeup: 3 })
  ];

  const bass = makeTrack(
    'instrument',
    {
      name: 'Sub Bass',
      color: '#2ee6c0',
      instrument: 'bass',
      instrumentParams: { wave: 0, cutoff: 560, resonance: 3, drive: 1.6, attack: 0.005, decay: 0.4, sustain: 0.5, release: 0.1 },
      volume: 0.85
    },
    1
  );
  bass.effects = [makeEffect('eq', { low: 2, midFreq: 700, midGain: -1.5, midQ: 1, high: -4 })];

  const pad = makeTrack(
    'instrument',
    {
      name: 'Warm Pad',
      color: '#a78bfa',
      instrument: 'pad',
      instrumentParams: { cutoff: 1500, resonance: 1.1, attack: 0.6, release: 1.8, detune: 16, spread: 0.7 },
      volume: 0.5
    },
    2
  );
  pad.effects = [makeEffect('reverb', { decay: 3.4, damping: 0.4, predelay: 0.03, mix: 0.32 })];

  const lead = makeTrack(
    'instrument',
    {
      name: 'Pluck Lead',
      color: '#ffb347',
      instrument: 'pluck',
      instrumentParams: { brightness: 0.65, decay: 0.3 },
      volume: 0.6,
      pan: 0.18
    },
    3
  );
  lead.effects = [makeEffect('delay', { time: 0.3, feedback: 0.32, tone: 4800, mix: 0.22 })];

  const drumNotes: Note[] = [];
  for (let bar = 0; bar < 8; bar++) {
    const b = bar * 4;
    drumNotes.push(makeNote(36, b, 0.25, 120));
    drumNotes.push(makeNote(36, b + 1.75, 0.25, 92));
    drumNotes.push(makeNote(36, b + 2, 0.25, 118));
    drumNotes.push(makeNote(36, b + 3.5, 0.25, 96));
    drumNotes.push(makeNote(38, b + 1, 0.25, 112));
    drumNotes.push(makeNote(38, b + 3, 0.25, 112));
    drumNotes.push(makeNote(39, b + 1, 0.25, 42));
    for (let i = 0; i < 8; i++) {
      drumNotes.push(makeNote(42, b + i * 0.5, 0.25, i % 2 === 0 ? 72 : 52));
    }
    if (bar % 2 === 1) drumNotes.push(makeNote(46, b + 3.5, 0.5, 80));
  }

  const roots = [33, 29, 36, 31, 33, 29, 36, 31];
  const bassNotes: Note[] = [];
  roots.forEach((root, i) => {
    const b = i * 4;
    bassNotes.push(makeNote(root, b, 1.6, 110));
    bassNotes.push(makeNote(root, b + 2, 1.2, 96));
    bassNotes.push(makeNote(root + 12, b + 3.5, 0.4, 84));
  });

  const chords = [
    [57, 60, 64],
    [53, 57, 60],
    [60, 64, 67],
    [55, 59, 62]
  ];
  const padNotes: Note[] = [];
  chords.forEach((chord, i) => {
    for (const pitch of chord) padNotes.push(makeNote(pitch, i * 8, 7.8, 78));
  });

  const melodyPitches = [76, 79, 81, 76, 74, 72, 74, 76, 72, 74, 76, 79, 81, 79, 76, 74];
  const leadNotes: Note[] = [];
  for (let bar = 0; bar < 8; bar++) {
    for (let i = 0; i < 4; i++) {
      if ((bar + i) % 5 === 3) continue;
      const idx = (bar * 4 + i) % melodyPitches.length;
      leadNotes.push(makeNote(melodyPitches[idx], bar * 4 + i * 0.75, 0.6, 88));
    }
  }

  drums.clips = [makeMidiClip('Drums 8 bars', 0, 32, drumNotes)];
  bass.clips = [makeMidiClip('Bass line', 0, 32, bassNotes)];
  pad.clips = [makeMidiClip('Am - F - C - G', 0, 32, padNotes)];
  lead.clips = [makeMidiClip('Melody', 0, 32, leadNotes)];

  return {
    version: PROJECT_VERSION,
    id: uid('proj'),
    name: 'Demo — Neon Nights',
    bpm: 100,
    timeSigNum: 4,
    timeSigDen: 4,
    tracks: [drums, bass, pad, lead],
    master: {
      volume: 0.82,
      effects: [
        makeEffect('eq', { low: 1, midFreq: 1200, midGain: 0.5, midQ: 0.8, high: 1 }),
        makeEffect('limiter', { threshold: -1, release: 0.1 })
      ]
    },
    loop: { enabled: true, start: 0, end: 32 },
    lengthBars: 32,
    createdAt: now,
    updatedAt: now
  };
}

export const TRACK_TEMPLATES: { id: string; label: string; type: TrackType; instrument: string }[] = [
  { id: 'piano', label: '钢琴轨', type: 'instrument', instrument: 'piano' },
  { id: 'synth', label: '合成器轨', type: 'instrument', instrument: 'synth' },
  { id: 'bass', label: '贝斯轨', type: 'instrument', instrument: 'bass' },
  { id: 'pad', label: '铺底弦乐', type: 'instrument', instrument: 'pad' },
  { id: 'drums', label: '鼓组轨', type: 'drum', instrument: 'drums' },
  { id: 'audio', label: '音频轨', type: 'audio', instrument: 'piano' }
];

export function instrumentName(id: string): string {
  return INSTRUMENTS[id]?.name ?? id;
}

export function effectName(type: EffectType): string {
  return EFFECTS[type]?.short ?? type;
}

export function projectEndBeat(p: Project): number {
  let end = 0;
  for (const t of p.tracks) for (const c of t.clips) end = Math.max(end, c.start + c.length);
  const minBars = 4;
  return Math.max(end, minBars * barLengthBeats(p.timeSigNum, p.timeSigDen));
}

export function findClip(p: Project, clipId: string): { track: Track; clip: Clip } | null {
  for (const t of p.tracks) {
    const c = t.clips.find((x) => x.id === clipId);
    if (c) return { track: t, clip: c };
  }
  return null;
}
