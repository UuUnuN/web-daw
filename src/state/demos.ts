import type { EffectInstance, Note, Project, Track } from '../types';
import {
  PROJECT_VERSION,
  createNeonNightsDemo,
  makeEffect,
  makeMidiClip,
  makeNote,
  makeTrack
} from './factory';
import { barLengthBeats } from '../utils/music';
import { uid } from '../utils/misc';

/* -------------------------------------------------------------------------- */
/*                                    types                                   */
/* -------------------------------------------------------------------------- */

export type DemoFamily = 'electronic' | 'hiphop' | 'cinematic' | 'pop' | 'jazz' | 'world' | 'game';
export type ChordQuality = 'maj' | 'min' | 'maj7' | 'min7' | 'dom7' | 'sus2' | 'add9' | 'min9';

export type DrumStyle =
  | 'house'
  | 'techno'
  | 'pop'
  | 'citypop'
  | 'disco'
  | 'progressive'
  | 'trap'
  | 'future'
  | 'dnb'
  | 'boombap'
  | 'blues'
  | 'bossa'
  | 'afro'
  | 'dembow'
  | 'reggae'
  | 'chiptune'
  | 'cinematic'
  | 'epic'
  | 'ambient'
  | 'waltz'
  | 'sixeight';

export type BassStyle =
  | 'sub'
  | 'lofi'
  | 'house'
  | 'techno'
  | 'rolling'
  | 'walking'
  | 'funk'
  | 'trap'
  | 'dnb'
  | 'dembow'
  | 'bossa'
  | 'waltz'
  | 'cinematic'
  | 'ambient'
  | 'chiptune'
  | 'blues'
  | 'pop'
  | 'afro'
  | 'reggae'
  | 'disco'
  | 'epic';

export type ChordStyle = 'sustain' | 'comp' | 'stabs' | 'supersaw' | 'arp' | 'waltz';
export type LeadStyle = 'melody' | 'arp' | 'bell' | 'riff' | 'sustain' | 'blues';
export type ChordInstrument = 'pad' | 'ep' | 'piano' | 'organ' | 'synth' | 'pluck';
export type LeadInstrument = 'pluck' | 'synth' | 'piano' | 'ep' | 'pad' | 'organ';

export interface ChordSpec {
  off: number;
  q: ChordQuality;
}

export interface DemoSpec {
  id: string;
  name: string;
  genre: string;
  family: DemoFamily;
  bpm: number;
  num?: number;
  den?: number;
  bars?: number;
  keyRoot: number;
  keyLabel: string;
  description: string;
  tags: string[];
  accent: string;
  prog: ChordSpec[];
  drums?: DrumStyle | 'none';
  kit?: number;
  swing?: number;
  percussion?: boolean;
  chordInst?: ChordInstrument;
  chordStyle?: ChordStyle;
  bass?: BassStyle | 'none';
  leadInst?: LeadInstrument;
  leadStyle?: LeadStyle;
  leadStart?: number;
  leadOctave?: number;
  leadWave?: number;
  leadCutoff?: number;
  leadRhythm?: number[];
  motif?: number[];
  arp?: boolean;
  arpStart?: number;
  lofi?: boolean;
}

export interface DemoMeta {
  id: string;
  name: string;
  genre: string;
  family: DemoFamily;
  bpm: number;
  meter: string;
  bars: number;
  keyLabel: string;
  description: string;
  tags: string[];
  accent: string;
  tracks: number;
  seconds: number;
}

export const DEMO_FAMILIES: { id: DemoFamily | 'all'; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'electronic', label: '电子' },
  { id: 'hiphop', label: '嘻哈 / 低音' },
  { id: 'cinematic', label: '氛围 / 影视' },
  { id: 'pop', label: '流行' },
  { id: 'jazz', label: '爵士 / 古典' },
  { id: 'world', label: '世界' },
  { id: 'game', label: '游戏' }
];

/* -------------------------------------------------------------------------- */
/*                                  constants                                 */
/* -------------------------------------------------------------------------- */

const QUALITIES: Record<ChordQuality, number[]> = {
  maj: [0, 4, 7],
  min: [0, 3, 7],
  maj7: [0, 4, 7, 11],
  min7: [0, 3, 7, 10],
  dom7: [0, 4, 7, 10],
  sus2: [0, 2, 7],
  add9: [0, 4, 7, 14],
  min9: [0, 3, 10, 14]
};

const LANE_PITCH = {
  kick: 36,
  snare: 38,
  clap: 39,
  hat: 42,
  openhat: 46,
  tom: 45,
  rim: 37,
  perc: 43
};

type Lane = keyof typeof LANE_PITCH;
type Hit = number | [number, number];

const sixteenths = (): Hit[] => Array.from({ length: 16 }, (_, i) => i / 16);
const eighths = (): Hit[] => Array.from({ length: 8 }, (_, i) => i / 8);

const P: Record<DrumStyle, Partial<Record<Lane, Hit[]>>> = {
  house: {
    kick: [0, 0.25, 0.5, 0.75],
    clap: [0.25, 0.75],
    hat: [0.125, 0.375, 0.625, 0.875],
    openhat: [
      [0.375, 68],
      [0.875, 68]
    ],
    perc: sixteenths()
  },
  techno: {
    kick: [0, 0.25, 0.5, 0.75],
    clap: [0.25, 0.75],
    hat: sixteenths(),
    openhat: [
      [0.125, 72],
      [0.375, 72],
      [0.625, 72],
      [0.875, 72]
    ],
    rim: [0.1875, 0.4375, 0.6875, 0.9375]
  },
  pop: {
    kick: [0, 0.5],
    snare: [0.25, 0.75],
    clap: [0.25, 0.75],
    hat: eighths(),
    openhat: [
      [0.375, 58],
      [0.875, 58]
    ],
    perc: sixteenths()
  },
  citypop: {
    kick: [0, 0.25, 0.5, 0.75],
    snare: [0.25, 0.75],
    clap: [0.25, 0.75],
    hat: sixteenths(),
    openhat: [
      [0.375, 62],
      [0.875, 62]
    ],
    perc: eighths()
  },
  disco: {
    kick: [0, 0.25, 0.5, 0.75],
    snare: [
      [0.25, 108],
      [0.75, 108],
      [0.125, 46],
      [0.625, 46]
    ],
    clap: [0.25, 0.75],
    hat: sixteenths(),
    openhat: [
      [0.375, 66],
      [0.875, 66]
    ],
    perc: sixteenths()
  },
  progressive: {
    kick: [0, 0.25, 0.5, 0.75],
    clap: [0.25, 0.75],
    hat: sixteenths(),
    openhat: [
      [0.125, 68],
      [0.375, 68],
      [0.625, 68],
      [0.875, 68]
    ],
    rim: [0.1875, 0.4375, 0.6875, 0.9375],
    perc: sixteenths()
  },
  trap: {
    kick: [
      [0, 120],
      [0.1875, 96],
      [0.625, 110],
      [0.875, 88]
    ],
    snare: [[0.5, 112]],
    clap: [[0.5, 82]],
    hat: sixteenths(),
    openhat: [[0.75, 70]],
    tom: [[0.9375, 70]]
  },
  future: {
    kick: [
      [0, 118],
      [0.25, 92],
      [0.5625, 104],
      [0.875, 90]
    ],
    snare: [[0.5, 114]],
    clap: [[0.5, 88]],
    hat: sixteenths(),
    openhat: [[0.5, 64]],
    perc: eighths()
  },
  dnb: {
    kick: [
      [0, 118],
      [0.6875, 102]
    ],
    snare: [
      [0.25, 112],
      [0.75, 112]
    ],
    hat: sixteenths(),
    openhat: [
      [0.375, 58],
      [0.875, 58]
    ],
    rim: [[0.4375, 44]],
    perc: eighths()
  },
  boombap: {
    kick: [
      [0, 114],
      [0.4375, 92],
      [0.625, 104],
      [0.8125, 86]
    ],
    snare: [[0.5, 112]],
    hat: eighths(),
    rim: [[0.75, 42]],
    perc: sixteenths()
  },
  blues: {
    kick: [0, 0.5],
    snare: [0.25, 0.75],
    hat: [0, 0.1875, 0.375, 0.5625, 0.75, 0.9375],
    openhat: [[0.5625, 52]],
    rim: [[0.375, 40]]
  },
  bossa: {
    kick: [
      [0, 62],
      [0.5, 54]
    ],
    rim: [0.25, 0.75],
    hat: sixteenths(),
    snare: [[0.75, 42]],
    perc: eighths()
  },
  afro: {
    kick: [0, 0.375, 0.625],
    clap: [0.5],
    hat: sixteenths(),
    perc: [0.125, 0.3125, 0.5625, 0.8125],
    tom: [[0.875, 74]]
  },
  dembow: {
    kick: [0, 0.375, 0.5, 0.875],
    snare: [0.1875, 0.375, 0.6875, 0.875],
    clap: [[0.5, 70]],
    hat: [0.125, 0.375, 0.625, 0.875],
    perc: [0.25, 0.75]
  },
  reggae: {
    kick: [[0.5, 104]],
    snare: [[0.5, 98]],
    hat: [0.125, 0.375, 0.625, 0.875],
    rim: [[0, 52]],
    perc: [0.25, 0.75]
  },
  chiptune: {
    kick: [0, 0.5],
    snare: [0.25, 0.75],
    hat: eighths(),
    openhat: [[0.375, 56]],
    perc: sixteenths()
  },
  cinematic: {
    kick: [[0, 96]],
    tom: [[0.75, 82]],
    openhat: [[0, 42]]
  },
  epic: {
    kick: [0, 0.5],
    tom: [0.25, 0.5, 0.75],
    snare: [0.25, 0.75],
    openhat: [[0, 50]]
  },
  ambient: {
    kick: [[0, 52]],
    rim: [[0.75, 40]]
  },
  waltz: {
    kick: [[0, 78]],
    snare: [0.333, 0.667],
    hat: [0.333, 0.667]
  },
  sixeight: {
    kick: [0, 0.5],
    snare: [0.333, 0.833],
    hat: [0, 0.1667, 0.333, 0.5, 0.667, 0.833],
    openhat: [[0.5, 48]],
    rim: [[0.1667, 42]]
  }
};

/* -------------------------------------------------------------------------- */
/*                                   helpers                                  */
/* -------------------------------------------------------------------------- */

const pc = (n: number) => ((Math.round(n) % 12) + 12) % 12;

const chordSpecAt = (spec: DemoSpec, bar: number) => spec.prog[bar % spec.prog.length];

const chordPc = (spec: DemoSpec, bar: number) => pc(spec.keyRoot + chordSpecAt(spec, bar).off);

const chordIntervals = (spec: DemoSpec, bar: number) => QUALITIES[chordSpecAt(spec, bar).q];

function defaultVel(lane: Lane, frac: number): number {
  switch (lane) {
    case 'kick':
      return 112;
    case 'snare':
      return 106;
    case 'clap':
      return 76;
    case 'hat':
      return Math.round(frac * 16) % 4 === 0 ? 72 : 52;
    case 'openhat':
      return 66;
    case 'rim':
      return 52;
    case 'perc':
      return 44;
    case 'tom':
      return 84;
    default:
      return 80;
  }
}

function addLaneHits(
  out: Note[],
  lane: Lane,
  hits: Hit[],
  bar: number,
  barBeats: number,
  swing: number
) {
  for (const h of hits) {
    const frac = Array.isArray(h) ? h[0] : h;
    const vel = Array.isArray(h) ? h[1] : defaultVel(lane, frac);
    const swung =
      swing > 0 && (lane === 'hat' || lane === 'perc' || lane === 'rim')
        ? frac + (Math.round(frac * 16) % 2 === 1 ? swing * 0.012 : 0)
        : frac;
    out.push(
      makeNote(
        LANE_PITCH[lane],
        bar * barBeats + Math.max(0, swung) * barBeats,
        Math.min(0.3, Math.max(0.06, barBeats / 8)),
        vel
      )
    );
  }
}

function drumNotes(spec: DemoSpec, bars: number, barBeats: number): Note[] {
  const out: Note[] = [];
  if (!spec.drums || spec.drums === 'none') return out;
  const style = spec.drums;
  const pattern = P[style];
  const swing = spec.swing ?? 0;
  for (let bar = 0; bar < bars; bar++) {
    if (style === 'ambient' && bar % 2 === 1) continue;
    if (style === 'cinematic') {
      addLaneHits(out, 'kick', [[0, 82]], bar, barBeats, 0);
      if (bar % 2 === 0) addLaneHits(out, 'tom', [[0.75, 74]], bar, barBeats, 0);
      if (bar % 4 === 0) addLaneHits(out, 'openhat', [[0, 40]], bar, barBeats, 0);
      if (bar % 8 === 7) addLaneHits(out, 'snare', [[0.5, 72]], bar, barBeats, 0);
      continue;
    }
    for (const [lane, hits] of Object.entries(pattern) as [Lane, Hit[]][]) {
      if (!hits) continue;
      addLaneHits(out, lane, hits, bar, barBeats, swing);
    }
    if (bar % 4 === 3 && ['techno', 'progressive', 'epic', 'disco'].includes(style)) {
      addLaneHits(out, 'tom', [[0.75, 76], [0.8125, 68]], bar, barBeats, 0);
    }
    if (bar % 8 === 7 && ['house', 'pop', 'citypop', 'progressive', 'disco'].includes(style)) {
      addLaneHits(out, 'snare', [[0.8125, 66], [0.875, 82], [0.9375, 94]], bar, barBeats, 0);
      addLaneHits(out, 'tom', [[0.9375, 78]], bar, barBeats, 0);
    }
  }
  return out;
}

function percNotes(spec: DemoSpec, bars: number, barBeats: number): Note[] {
  const out: Note[] = [];
  const style = spec.drums ?? 'pop';
  for (let bar = 0; bar < bars; bar++) {
    const add = (lane: Lane, hits: Hit[]) => addLaneHits(out, lane, hits, bar, barBeats, spec.swing ?? 0);
    switch (style) {
      case 'bossa':
        add('hat', sixteenths());
        add('rim', [0.25, 0.75]);
        break;
      case 'afro':
        add('perc', [0.125, 0.3125, 0.5625, 0.8125]);
        add('tom', [[0.875, 68]]);
        add('hat', eighths());
        break;
      case 'citypop':
      case 'disco':
        add('hat', sixteenths());
        add('rim', [0.125, 0.375, 0.625, 0.875]);
        break;
      case 'reggae':
        add('rim', [0.125, 0.625]);
        add('perc', [[0.375, 42]]);
        break;
      case 'dembow':
        add('perc', [0.125, 0.375, 0.625, 0.875]);
        add('hat', eighths());
        break;
      case 'sixeight':
        add('hat', [0, 0.1667, 0.333, 0.5, 0.667, 0.833]);
        add('rim', [0.333, 0.833]);
        break;
      default:
        add('rim', [0.25, 0.75]);
        add('perc', [0.125, 0.625]);
        add('hat', eighths());
    }
  }
  return out;
}

/* --------------------------------- bass ----------------------------------- */

function bassHits(spec: DemoSpec, bar: number): [number, number, number, number][] {
  const style = spec.bass ?? 'sub';
  const third = chordIntervals(spec, bar)[1] ?? 4;
  switch (style) {
    case 'lofi':
      return [
        [0, 0, 0.42, 103],
        [0.5, 7, 0.18, 84],
        [0.75, 3, 0.14, 78]
      ];
    case 'house':
      return [
        [0, 0, 0.16, 112],
        [0.125, 0, 0.09, 88],
        [0.375, 0, 0.09, 92],
        [0.5, 0, 0.12, 104],
        [0.625, 12, 0.09, 86],
        [0.875, 0, 0.09, 90]
      ];
    case 'techno':
      return Array.from({ length: 16 }, (_, i) => [
        i / 16,
        i % 4 === 2 ? 12 : 0,
        0.045,
        i % 4 === 0 ? 98 : 78
      ]) as [number, number, number, number][];
    case 'rolling':
      return Array.from({ length: 8 }, (_, i) => [
        i / 8,
        i % 4 === 2 ? 12 : 0,
        0.09,
        i % 2 === 0 ? 102 : 88
      ]) as [number, number, number, number][];
    case 'walking':
      return [
        [0, 0, 0.21, 104],
        [0.25, third, 0.21, 90],
        [0.5, 7, 0.21, 96],
        [0.75, 12, 0.21, 86]
      ];
    case 'funk':
      return [
        [0, 0, 0.08, 110],
        [0.125, 0, 0.06, 82],
        [0.25, 12, 0.06, 92],
        [0.375, 0, 0.07, 86],
        [0.5, 7, 0.08, 100],
        [0.625, 0, 0.06, 82],
        [0.75, 12, 0.06, 92],
        [0.875, third, 0.06, 84]
      ];
    case 'trap':
      return [
        [0, 0, 0.36, 116],
        [0.375, 0, 0.2, 98],
        [0.5, 0, 0.24, 106],
        [0.75, 12, 0.16, 86]
      ];
    case 'dnb':
      return [
        [0, 0, 0.21, 114],
        [0.5, 0, 0.17, 100],
        [0.75, 7, 0.16, 88]
      ];
    case 'dembow':
      return [
        [0, 0, 0.17, 112],
        [0.375, 0, 0.13, 94],
        [0.5, 0, 0.17, 104],
        [0.875, 12, 0.09, 86]
      ];
    case 'bossa':
      return [
        [0, 0, 0.32, 98],
        [0.5, 7, 0.2, 86],
        [0.75, third, 0.16, 82]
      ];
    case 'waltz':
      return [
        [0, 0, 0.28, 102],
        [0.333, 7, 0.25, 90],
        [0.667, third, 0.22, 84]
      ];
    case 'cinematic':
      return [[0, 0, 0.97, 94]];
    case 'ambient':
      return [[0, 0, 0.97, 78]];
    case 'chiptune':
      return Array.from({ length: 8 }, (_, i) => [
        i / 8,
        i % 2 === 1 ? 12 : 0,
        0.09,
        i % 2 === 0 ? 98 : 86
      ]) as [number, number, number, number][];
    case 'blues':
      return [0, 0.1875, 0.375, 0.5625, 0.75, 0.9375].map((f, i) => [
        f,
        [0, third, 7, 9, 7, third][i],
        0.15,
        94 - (i % 2) * 8
      ]) as [number, number, number, number][];
    case 'pop':
      return [
        [0, 0, 0.18, 110],
        [0.25, 0, 0.18, 90],
        [0.5, 0, 0.18, 102],
        [0.75, 12, 0.18, 88]
      ];
    case 'afro':
      return [
        [0, 0, 0.21, 110],
        [0.375, 0, 0.16, 94],
        [0.5, 12, 0.12, 88],
        [0.625, 0, 0.16, 100],
        [0.875, 7, 0.12, 84]
      ];
    case 'reggae':
      return [
        [0, 0, 0.68, 106],
        [0.5, 0, 0.3, 94]
      ];
    case 'disco':
      return Array.from({ length: 8 }, (_, i) => [
        i / 8,
        i % 2 === 1 ? 12 : 0,
        0.09,
        i % 2 === 0 ? 100 : 86
      ]) as [number, number, number, number][];
    case 'epic':
      return [
        [0, 0, 0.97, 100],
        [0.5, 0, 0.36, 88]
      ];
    default:
      return [
        [0, 0, 0.88, 108],
        [0.75, 7, 0.14, 88]
      ];
  }
}

function bassNotes(spec: DemoSpec, bars: number, barBeats: number): Note[] {
  const out: Note[] = [];
  if (!spec.bass || spec.bass === 'none') return out;
  for (let bar = 0; bar < bars; bar++) {
    const root = 36 + chordPc(spec, bar);
    for (const [frac, interval, lenFrac, vel] of bassHits(spec, bar)) {
      out.push(
        makeNote(
          root + interval,
          bar * barBeats + frac * barBeats,
          Math.min(barBeats * 0.96, Math.max(0.08, lenFrac * barBeats)),
          vel
        )
      );
    }
  }
  return out;
}

/* --------------------------------- chords --------------------------------- */

function chordNotes(spec: DemoSpec, bars: number, barBeats: number): Note[] {
  const out: Note[] = [];
  const style = spec.chordStyle ?? 'sustain';
  for (let bar = 0; bar < bars; bar++) {
    const root = 60 + chordPc(spec, bar);
    const intervals = chordIntervals(spec, bar);
    const pitches = intervals.map((i) => root + i);
    const push = (pitch: number, frac: number, lenFrac: number, vel: number) => {
      out.push(
        makeNote(
          pitch,
          bar * barBeats + frac * barBeats,
          Math.max(0.08, lenFrac * barBeats),
          vel
        )
      );
    };
    switch (style) {
      case 'comp': {
        const rhythm = bar % 2 === 0 ? [0, 0.375, 0.625] : [0, 0.5, 0.75];
        for (const f of rhythm) {
          for (const p of pitches) push(p + (f === 0.75 ? 12 : 0), f, 0.17, 66 + (f === 0 ? 4 : 0));
        }
        break;
      }
      case 'stabs': {
        for (const f of [0.125, 0.375, 0.625, 0.875]) {
          for (const p of pitches) push(p, f, 0.075, 58);
        }
        break;
      }
      case 'supersaw': {
        for (const f of [0, 0.5]) {
          for (const p of pitches) push(p, f, 0.43, 72);
          push(root + 12, f, 0.43, 64);
        }
        break;
      }
      case 'arp': {
        const order = [0, 1, 2, 3, 2, 1, 0, 2];
        for (let i = 0; i < 16; i++) {
          const idx = order[i % order.length];
          const p = root + intervals[idx % intervals.length] + 12 * Math.floor(idx / intervals.length);
          push(p, i / 16, 0.055, 54 + (i % 4 === 0 ? 8 : 0));
        }
        break;
      }
      case 'waltz': {
        push(root, 0, 0.3, 64);
        for (const f of [0.333, 0.667]) {
          for (const p of pitches.slice(1)) push(p, f, 0.27, 60);
        }
        break;
      }
      default: {
        for (const p of pitches) push(p, 0, 0.97, 62);
        break;
      }
    }
  }
  return out;
}

/* ---------------------------------- lead ---------------------------------- */

function leadNotes(spec: DemoSpec, bars: number, barBeats: number): Note[] {
  const out: Note[] = [];
  if (!spec.leadInst || !spec.leadStyle) return out;
  const startBar = Math.max(0, Math.min(bars - 1, spec.leadStart ?? (bars >= 12 ? 4 : 2)));
  const base = spec.leadOctave ?? 72;
  const rhythm = spec.leadRhythm ?? [0, 0.375, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25];
  const motif = spec.motif ?? [0, 1, 2, 1, 0, 2, 3, 2];

  const noteLength = () => {
    switch (spec.leadInst) {
      case 'pluck':
        return 0.16;
      case 'synth':
        return 0.3;
      case 'piano':
        return 0.4;
      case 'ep':
        return 0.3;
      case 'organ':
        return 0.2;
      default:
        return 0.5;
    }
  };

  for (let bar = startBar; bar < bars; bar++) {
    const root = base + chordPc(spec, bar);
    const intervals = chordIntervals(spec, bar);
    const relBar = bar - startBar;
    const remain = (bars - bar) * barBeats;

    if (spec.leadStyle === 'sustain') {
      if (bar % 2 !== 0) continue;
      const len = Math.min(barBeats * 1.9, remain);
      out.push(
        makeNote(root + 12, relBar * barBeats, len, 72)
      );
      continue;
    }

    if (spec.leadStyle === 'arp') {
      const steps = spec.bpm >= 120 ? 16 : 8;
      for (let i = 0; i < steps; i++) {
        const idx = i % (intervals.length + 2);
        const p = root + intervals[idx % intervals.length] + 12 * Math.floor(idx / intervals.length);
        const f = i / steps;
        out.push(
          makeNote(
            p,
            relBar * barBeats + f * barBeats,
            Math.min(
              Math.max(0.06, (barBeats / steps) * 0.7),
              Math.max(0.06, remain - f * barBeats)
            ),
            52 + (i % 4 === 0 ? 12 : 0)
          )
        );
      }
      continue;
    }

    const isBell = spec.leadStyle === 'bell';
    const isBlues = spec.leadStyle === 'blues';
    const rhythmHere = isBlues
      ? [0, 0.1875, 0.375, 0.5625, 0.75, 0.9375]
      : isBell
        ? rhythm.filter((_, i) => i % 2 === 0)
        : rhythm;

    rhythmHere.forEach((f, k) => {
      if (bar % 8 === 7 && k >= rhythmHere.length - 2) return;
      const idx = (bar * rhythmHere.length + k) % motif.length;
      const m = motif[idx];
      const p =
        root +
        intervals[m % intervals.length] +
        12 * Math.floor(m / intervals.length) +
        (isBell ? 12 : 0);
      const maxLen = Math.max(0.1, remain - f * barBeats);
      const len = isBell
        ? Math.min(barBeats * 0.6, maxLen)
        : Math.min(Math.max(0.12, noteLength() * barBeats), maxLen);
      out.push(
        makeNote(
          p,
          relBar * barBeats + f * barBeats,
          Math.max(0.1, len),
          isBell ? 64 : 74 + (k % 3) * 6
        )
      );
    });
  }
  return out;
}

function arpNotes(spec: DemoSpec, bars: number, barBeats: number): Note[] {
  if (!spec.arp) return [];
  const out: Note[] = [];
  const startBar = Math.max(0, Math.min(bars - 1, spec.arpStart ?? 4));
  const slow = spec.bpm < 100;
  const steps = slow ? 8 : 16;
  for (let bar = startBar; bar < bars; bar++) {
    const root = 72 + chordPc(spec, bar);
    const intervals = chordIntervals(spec, bar);
    for (let i = 0; i < steps; i++) {
      const idx = (i + bar) % (intervals.length + 2);
      const p = root + intervals[idx % intervals.length] + 12 * Math.floor(idx / intervals.length);
      out.push(
        makeNote(
          p,
          (bar - startBar) * barBeats + (i / steps) * barBeats,
          Math.min(
            Math.max(0.07, (barBeats / steps) * 0.8),
            Math.max(0.07, (bars - bar) * barBeats - (i / steps) * barBeats)
          ),
          44 + (i % 4 === 0 ? 10 : 0)
        )
      );
    }
  }
  return out;
}

/* ----------------------------------- fx ----------------------------------- */

const eq = (low: number, high: number) =>
  makeEffect('eq', { low, midFreq: 1100, midGain: 0, midQ: 1, high });

const comp = (threshold = -16) =>
  makeEffect('compressor', { threshold, ratio: 3.5, attack: 0.02, release: 0.16, knee: 4, makeup: 2 });

const reverb = (decay = 2.4, mix = 0.24) =>
  makeEffect('reverb', { decay, damping: 0.45, predelay: 0.02, mix });

const delay = (time = 0.28, mix = 0.18) =>
  makeEffect('delay', { time, feedback: 0.26, tone: 4600, mix });

const chorus = (mix = 0.24) => makeEffect('chorus', { rate: 0.6, depth: 0.35, mix });

const distortion = (drive = 2.4, mix = 0.25) =>
  makeEffect('distortion', { drive, tone: 0.45, mix });

function drumFx(spec: DemoSpec) {
  const fx = [eq(spec.lofi ? 1 : 2, spec.lofi ? -4 : 2), comp(-18)];
  if (spec.drums === 'ambient' || spec.drums === 'cinematic') fx.push(reverb(3.2, 0.2));
  return fx;
}

function bassFx(spec: DemoSpec) {
  const fx = [eq(2, -4), comp(-20)];
  if (spec.bass === 'techno' || spec.bass === 'trap') fx.push(distortion(2.6, 0.2));
  return fx;
}

function chordFx(spec: DemoSpec) {
  const inst = spec.chordInst ?? 'pad';
  const fx: EffectInstance[] = [];
  if (inst === 'pad' || inst === 'ep' || inst === 'organ' || inst === 'synth') fx.push(chorus(0.2));
  if (inst !== 'pluck') fx.push(reverb(spec.drums === 'ambient' ? 5.5 : 2.8, spec.drums === 'ambient' ? 0.4 : 0.24));
  if (inst === 'pluck') fx.push(delay(0.26, 0.16));
  if (spec.lofi) fx.push(eq(-1, -6));
  return fx;
}

function leadFx(spec: DemoSpec) {
  return [delay(spec.bpm > 140 ? 0.19 : 0.28, 0.17), reverb(spec.drums === 'ambient' ? 5 : 2.6, 0.2)];
}

/* -------------------------------- instruments ------------------------------ */

function bassParams(style: BassStyle | 'none' | undefined): Record<string, number> {
  switch (style) {
    case 'trap':
      return { wave: 0, cutoff: 210, resonance: 2, drive: 2.2, attack: 0.01, decay: 0.9, sustain: 0.92, release: 0.3 };
    case 'techno':
      return { wave: 2, cutoff: 1800, resonance: 9, drive: 3.4, attack: 0.003, decay: 0.2, sustain: 0.35, release: 0.08 };
    case 'house':
    case 'disco':
      return { wave: 1, cutoff: 720, resonance: 5, drive: 1.9, attack: 0.005, decay: 0.25, sustain: 0.45, release: 0.1 };
    case 'dnb':
      return { wave: 0, cutoff: 430, resonance: 3, drive: 2.3, attack: 0.005, decay: 0.35, sustain: 0.55, release: 0.1 };
    case 'walking':
    case 'blues':
      return { wave: 2, cutoff: 900, resonance: 2.2, drive: 1.3, attack: 0.01, decay: 0.4, sustain: 0.4, release: 0.16 };
    case 'reggae':
      return { wave: 0, cutoff: 300, resonance: 2, drive: 2.6, attack: 0.01, decay: 0.5, sustain: 0.8, release: 0.2 };
    case 'ambient':
    case 'cinematic':
    case 'epic':
      return { wave: 0, cutoff: 380, resonance: 1.5, drive: 1.2, attack: 0.06, decay: 0.6, sustain: 0.8, release: 0.5 };
    case 'funk':
      return { wave: 1, cutoff: 1100, resonance: 6, drive: 2.2, attack: 0.004, decay: 0.18, sustain: 0.3, release: 0.08 };
    default:
      return { wave: 0, cutoff: 560, resonance: 3.2, drive: 1.6, attack: 0.006, decay: 0.4, sustain: 0.5, release: 0.12 };
  }
}

function chordParams(inst: ChordInstrument, spec: DemoSpec): Record<string, number> {
  switch (inst) {
    case 'ep':
      return { ratio: spec.lofi ? 5 : 7, decay: spec.lofi ? 1.1 : 1.5, release: 0.4, tremolo: 0.18 };
    case 'piano':
      return { tone: spec.lofi ? 0.42 : 0.55, decay: 2.1, release: 0.4 };
    case 'organ':
      return { drawbar2: 0.55, drawbar3: 0.3, drawbar4: 0.18, attack: 0.008, release: 0.14 };
    case 'synth':
      return { wave: 0, cutoff: spec.lofi ? 1600 : 3000, resonance: 2.2, attack: 0.01, decay: 0.3, sustain: 0.5, release: 0.4, detune: 16, unison: 3 };
    case 'pluck':
      return { brightness: 0.62, decay: 0.28 };
    default:
      return {
        cutoff: spec.drums === 'ambient' ? 1300 : spec.lofi ? 950 : 2100,
        resonance: 1.1,
        attack: spec.drums === 'ambient' ? 1.1 : 0.45,
        release: spec.drums === 'ambient' ? 3.4 : 1.8,
        detune: 16,
        spread: 0.72
      };
  }
}

function leadParams(inst: LeadInstrument, spec: DemoSpec): Record<string, number> {
  switch (inst) {
    case 'pluck':
      return { brightness: spec.leadStyle === 'bell' ? 0.8 : 0.66, decay: spec.leadStyle === 'bell' ? 0.6 : 0.3 };
    case 'piano':
      return { tone: 0.55, decay: 2.4, release: 0.5 };
    case 'ep':
      return { ratio: 7, decay: 1.4, release: 0.4, tremolo: 0.12 };
    case 'pad':
      return { cutoff: 1600, resonance: 1, attack: 0.6, release: 2.5, detune: 18, spread: 0.7 };
    case 'organ':
      return { drawbar2: 0.6, drawbar3: 0.35, drawbar4: 0.2, attack: 0.01, release: 0.15 };
    default:
      return {
        wave: spec.leadWave ?? 0,
        cutoff: spec.leadCutoff ?? 3600,
        resonance: 2.5,
        attack: 0.01,
        decay: 0.3,
        sustain: 0.55,
        release: 0.3,
        detune: 10,
        unison: 2
      };
  }
}

/* -------------------------------------------------------------------------- */
/*                                   builder                                  */
/* -------------------------------------------------------------------------- */

const CHORD_LABEL: Record<ChordInstrument, string> = {
  pad: 'Pad',
  ep: 'EP Chords',
  piano: 'Piano',
  organ: 'Organ',
  synth: 'Synth Chords',
  pluck: 'Pluck Chords'
};

function makeDemoTrack(
  type: Track['type'],
  name: string,
  color: string,
  instrument: string,
  params: Record<string, number>,
  volume: number,
  pan: number,
  effects: Track['effects'],
  index: number
) {
  return makeTrack(
    type,
    {
      name,
      color,
      instrument,
      instrumentParams: params,
      volume,
      pan,
      effects
    },
    index
  );
}

function buildDemo(spec: DemoSpec): Project {
  const num = spec.num ?? 4;
  const den = spec.den ?? 4;
  const bars = spec.bars ?? 16;
  const barBeats = barLengthBeats(num, den);
  const full = bars * barBeats;
  const tracks: Track[] = [];

  if (spec.drums && spec.drums !== 'none') {
    const t = makeDemoTrack(
      'drum',
      'Drums',
      '#ff6b8b',
      'drums',
      { kit: spec.kit ?? 1, tune: 0 },
      spec.drums === 'ambient' ? 0.52 : 0.8,
      0,
      drumFx(spec),
      tracks.length
    );
    t.clips = [makeMidiClip('Beat', 0, full, drumNotes(spec, bars, barBeats))];
    tracks.push(t);
  }

  if (spec.percussion) {
    const t = makeDemoTrack(
      'drum',
      'Percussion',
      '#f472b6',
      'drums',
      { kit: 2, tune: spec.drums === 'bossa' ? 2 : 0 },
      0.38,
      0.28,
      [eq(1, 3), reverb(1.2, 0.14)],
      tracks.length
    );
    t.clips = [makeMidiClip('Perc', 0, full, percNotes(spec, bars, barBeats))];
    tracks.push(t);
  }

  if (spec.bass && spec.bass !== 'none') {
    const t = makeDemoTrack(
      'instrument',
      'Bass',
      '#2ee6c0',
      'bass',
      bassParams(spec.bass),
      0.82,
      0,
      bassFx(spec),
      tracks.length
    );
    t.clips = [makeMidiClip('Bass line', 0, full, bassNotes(spec, bars, barBeats))];
    tracks.push(t);
  }

  const chordInst = spec.chordInst ?? 'pad';
  {
    const t = makeDemoTrack(
      'instrument',
      CHORD_LABEL[chordInst],
      '#a78bfa',
      chordInst,
      chordParams(chordInst, spec),
      chordInst === 'pad' ? 0.42 : 0.5,
      chordInst === 'pad' ? -0.08 : 0,
      chordFx(spec),
      tracks.length
    );
    t.clips = [makeMidiClip('Harmony', 0, full, chordNotes(spec, bars, barBeats))];
    tracks.push(t);
  }

  if (spec.leadInst && spec.leadStyle) {
    const startBar = Math.max(0, Math.min(bars - 1, spec.leadStart ?? (bars >= 12 ? 4 : 2)));
    const notes = leadNotes(spec, bars, barBeats);
    if (notes.length) {
      const t = makeDemoTrack(
        'instrument',
        'Lead',
        '#ffb347',
        spec.leadInst,
        leadParams(spec.leadInst, spec),
        0.52,
        0.12,
        leadFx(spec),
        tracks.length
      );
      t.clips = [
        makeMidiClip('Lead', startBar * barBeats, (bars - startBar) * barBeats, notes)
      ];
      tracks.push(t);
    }
  }

  if (spec.arp) {
    const startBar = Math.max(0, Math.min(bars - 1, spec.arpStart ?? 4));
    const notes = arpNotes(spec, bars, barBeats);
    if (notes.length) {
      const t = makeDemoTrack(
        'instrument',
        'Arp',
        '#4dd4ff',
        'pluck',
        { brightness: 0.72, decay: 0.22 },
        0.3,
        -0.22,
        [delay(0.24, 0.2), reverb(1.8, 0.18)],
        tracks.length
      );
      t.clips = [
        makeMidiClip('Arp', startBar * barBeats, (bars - startBar) * barBeats, notes)
      ];
      tracks.push(t);
    }
  }

  const now = Date.now();
  return {
    version: PROJECT_VERSION,
    id: uid('proj'),
    name: spec.name,
    bpm: spec.bpm,
    timeSigNum: num,
    timeSigDen: den,
    tracks,
    master: {
      volume: 0.82,
      effects: [
        eq(spec.lofi ? -2 : 0.8, spec.lofi ? -6 : 1.2),
        makeEffect('limiter', { threshold: -1.2, release: 0.1 })
      ]
    },
    loop: { enabled: true, start: 0, end: full },
    lengthBars: bars + 8,
    createdAt: now,
    updatedAt: now
  };
}

/* -------------------------------------------------------------------------- */
/*                                 demo specs                                 */
/* -------------------------------------------------------------------------- */

const c = (off: number, q: ChordQuality): ChordSpec => ({ off, q });

const SPECS: DemoSpec[] = [
  {
    id: 'midnight-lofi',
    name: 'Midnight Lo-Fi',
    genre: 'Lo-Fi Hip Hop',
    family: 'hiphop',
    bpm: 76,
    bars: 8,
    keyRoot: 60,
    keyLabel: 'C 大调',
    accent: '#a78bfa',
    description: '磁带质感的电钢、慵懒摇摆鼓点与夜行旋律。',
    tags: ['chill', 'swing', 'vinyl'],
    prog: [c(0, 'maj7'), c(-3, 'min7'), c(2, 'min7'), c(-5, 'dom7')],
    drums: 'boombap',
    kit: 2,
    swing: 0.45,
    chordInst: 'ep',
    chordStyle: 'comp',
    bass: 'lofi',
    leadInst: 'pluck',
    leadStyle: 'riff',
    leadStart: 2,
    leadRhythm: [0, 0.375, 0.75, 1.75, 2.25, 2.75, 3.25],
    motif: [0, 2, 1, 3, 2, 0, 4],
    lofi: true
  },
  {
    id: 'deep-house',
    name: 'Deep House Pulse',
    genre: 'Deep House',
    family: 'electronic',
    bpm: 122,
    keyRoot: 53,
    keyLabel: 'F 小调',
    accent: '#4dd4ff',
    description: '四拍底鼓、离拍开镲与管风琴切分和弦的深夜舞池。',
    tags: ['club', 'groove', 'organ'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(3, 'maj'), c(-2, 'maj')],
    drums: 'house',
    kit: 1,
    chordInst: 'organ',
    chordStyle: 'stabs',
    bass: 'house',
    leadInst: 'pluck',
    leadStyle: 'riff',
    leadStart: 4,
    leadRhythm: [0, 0.375, 0.625, 0.875, 1.375, 1.625, 2.375, 2.625, 3.375],
    motif: [2, 1, 2, 3, 1, 2, 0, 2, 4]
  },
  {
    id: 'warehouse-techno',
    name: 'Warehouse 909',
    genre: 'Techno',
    family: 'electronic',
    bpm: 132,
    keyRoot: 57,
    keyLabel: 'A 小调',
    accent: '#38bdf8',
    description: '工业感 909 鼓组、酸性贝斯与持续推进的琶音。',
    tags: ['acid', 'dark', 'driving'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(5, 'min'), c(7, 'min')],
    drums: 'techno',
    kit: 0,
    chordInst: 'synth',
    chordStyle: 'stabs',
    bass: 'techno',
    leadInst: 'synth',
    leadStyle: 'arp',
    leadStart: 8,
    leadOctave: 72,
    leadWave: 0,
    leadCutoff: 2800
  },
  {
    id: 'trap-heat',
    name: 'Trap Heat',
    genre: 'Trap',
    family: 'hiphop',
    bpm: 140,
    keyRoot: 55,
    keyLabel: 'G 小调',
    accent: '#fb7185',
    description: '半拍鼓组、808 长音与冷色钟琴旋律。',
    tags: ['808', 'half-time', 'dark'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(3, 'maj'), c(-2, 'maj')],
    drums: 'trap',
    kit: 0,
    chordInst: 'pad',
    chordStyle: 'sustain',
    bass: 'trap',
    leadInst: 'synth',
    leadStyle: 'bell',
    leadStart: 4,
    leadRhythm: [0, 0.75, 1.5, 2.25, 3, 3.5],
    motif: [0, 4, 2, 5, 1, 3],
    leadWave: 2,
    leadCutoff: 5200
  },
  {
    id: 'liquid-dnb',
    name: 'Liquid DnB',
    genre: 'Drum & Bass',
    family: 'hiphop',
    bpm: 174,
    keyRoot: 54,
    keyLabel: 'F# 小调',
    accent: '#2ee6c0',
    description: '滚动子低音、碎拍与柔和的铺底琶音。',
    tags: ['liquid', 'breakbeat', 'rolling'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(3, 'maj'), c(-2, 'maj')],
    drums: 'dnb',
    kit: 1,
    chordInst: 'pad',
    chordStyle: 'sustain',
    bass: 'dnb',
    leadInst: 'pluck',
    leadStyle: 'melody',
    leadStart: 8,
    leadRhythm: [0, 0.5, 1.25, 2, 2.75, 3.5],
    motif: [0, 2, 1, 3, 2, 4, 3],
    arp: true,
    arpStart: 4
  },
  {
    id: 'sunset-bossa',
    name: 'Sunset Bossa',
    genre: 'Bossa Nova',
    family: 'jazz',
    bpm: 96,
    keyRoot: 62,
    keyLabel: 'D 大调',
    accent: '#ffb347',
    description: '七和弦电钢、行走贝斯与轻柔沙锤的黄昏午后。',
    tags: ['latin', 'jazz', 'warm'],
    prog: [c(0, 'maj7'), c(-3, 'min7'), c(2, 'min7'), c(-5, 'dom7')],
    drums: 'bossa',
    kit: 2,
    percussion: true,
    chordInst: 'ep',
    chordStyle: 'comp',
    bass: 'walking',
    leadInst: 'synth',
    leadStyle: 'melody',
    leadStart: 4,
    leadRhythm: [0, 0.375, 0.75, 1.5, 2.25, 2.75],
    motif: [0, 2, 1, 3, 0, 2],
    leadWave: 2,
    leadCutoff: 4200
  },
  {
    id: 'cinematic-dawn',
    name: 'Cinematic Dawn',
    genre: 'Cinematic',
    family: 'cinematic',
    bpm: 68,
    bars: 12,
    keyRoot: 62,
    keyLabel: 'D 小调',
    accent: '#f472b6',
    description: '弦乐铺底、钢琴主题与定音鼓重击构成的电影开场。',
    tags: ['score', 'strings', 'epic'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(3, 'maj'), c(-2, 'maj')],
    drums: 'cinematic',
    kit: 2,
    chordInst: 'pad',
    chordStyle: 'sustain',
    bass: 'cinematic',
    leadInst: 'piano',
    leadStyle: 'sustain',
    leadStart: 2,
    leadOctave: 60,
    motif: [0, 2, 1, 3]
  },
  {
    id: 'tokyo-citypop',
    name: 'Tokyo City Pop',
    genre: 'City Pop',
    family: 'pop',
    bpm: 112,
    keyRoot: 64,
    keyLabel: 'E 大调',
    accent: '#facc15',
    description: '放克贝斯、明快电钢与霓虹夜景般的副歌旋律。',
    tags: ['80s', 'funk', 'neon'],
    prog: [c(0, 'maj7'), c(-3, 'min7'), c(2, 'min7'), c(-5, 'dom7')],
    drums: 'citypop',
    kit: 1,
    percussion: true,
    chordInst: 'ep',
    chordStyle: 'comp',
    bass: 'funk',
    leadInst: 'pluck',
    leadStyle: 'melody',
    leadStart: 4,
    leadRhythm: [0, 0.125, 0.25, 0.5, 0.625, 0.75, 1.125, 1.5, 1.75, 2.25, 2.5, 3.25],
    motif: [0, 2, 1, 3, 2, 4, 1, 3],
    arp: true,
    arpStart: 8
  },
  {
    id: 'afro-sunrise',
    name: 'Afro Sunrise',
    genre: 'Afro House',
    family: 'world',
    bpm: 118,
    keyRoot: 59,
    keyLabel: 'B 小调',
    accent: '#9ae66e',
    description: '切分手鼓、跳跃贝斯与马林巴式拨弦的日出律动。',
    tags: ['tribal', 'percussion', 'sunrise'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(3, 'maj'), c(-2, 'maj')],
    drums: 'afro',
    kit: 2,
    percussion: true,
    chordInst: 'pad',
    chordStyle: 'sustain',
    bass: 'afro',
    leadInst: 'pluck',
    leadStyle: 'riff',
    leadStart: 4,
    leadRhythm: [0, 0.25, 0.375, 0.625, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25],
    motif: [0, 2, 1, 2, 3, 1, 2, 4],
    arp: true,
    arpStart: 8
  },
  {
    id: 'chiptune-quest',
    name: 'Chiptune Quest',
    genre: 'Chiptune',
    family: 'game',
    bpm: 150,
    keyRoot: 60,
    keyLabel: 'C 大调',
    accent: '#22d3ee',
    description: '方波主旋律、快速琶音与 8-bit 鼓点的像素冒险。',
    tags: ['8-bit', 'square', 'adventure'],
    prog: [c(0, 'maj'), c(-3, 'min'), c(5, 'maj'), c(-5, 'maj')],
    drums: 'chiptune',
    kit: 1,
    chordInst: 'synth',
    chordStyle: 'stabs',
    bass: 'chiptune',
    leadInst: 'synth',
    leadStyle: 'arp',
    leadStart: 0,
    leadOctave: 72,
    leadWave: 1,
    leadCutoff: 7000
  },
  {
    id: 'future-bloom',
    name: 'Future Bloom',
    genre: 'Future Bass',
    family: 'electronic',
    bpm: 150,
    keyRoot: 56,
    keyLabel: 'Ab 大调',
    accent: '#c084fc',
    description: '超级锯齿和弦、切碎人声般的钟琴与爆发式低音。',
    tags: ['supersaw', 'bright', 'festival'],
    prog: [c(0, 'maj'), c(7, 'maj'), c(9, 'min'), c(5, 'maj')],
    drums: 'future',
    kit: 0,
    chordInst: 'synth',
    chordStyle: 'supersaw',
    bass: 'trap',
    leadInst: 'synth',
    leadStyle: 'bell',
    leadStart: 4,
    leadRhythm: [0, 0.75, 1.5, 2.25, 2.75, 3.25],
    motif: [0, 4, 2, 5, 3],
    leadWave: 0,
    leadCutoff: 6000,
    arp: true,
    arpStart: 8
  },
  {
    id: 'reggaeton-sol',
    name: 'Reggaeton Sol',
    genre: 'Reggaeton',
    family: 'world',
    bpm: 96,
    keyRoot: 57,
    keyLabel: 'A 小调',
    accent: '#fb923c',
    description: 'Dembow 鼓型、808 低音与夏日拨弦 hook。',
    tags: ['dembow', 'summer', 'latin'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(3, 'maj'), c(-2, 'maj')],
    drums: 'dembow',
    kit: 0,
    percussion: true,
    chordInst: 'pluck',
    chordStyle: 'stabs',
    bass: 'dembow',
    leadInst: 'pluck',
    leadStyle: 'riff',
    leadStart: 4,
    leadRhythm: [0, 0.25, 0.5, 0.75, 1.25, 1.5, 1.75, 2.25, 2.75, 3.25],
    motif: [0, 2, 1, 2, 3, 1, 2, 0]
  },
  {
    id: 'boom-bap-gold',
    name: 'Boom Bap Gold',
    genre: 'Boom Bap',
    family: 'hiphop',
    bpm: 90,
    keyRoot: 52,
    keyLabel: 'E 小调',
    accent: '#d97706',
    description: '90 年代采样感钢琴、摇摆鼓组与行走低音。',
    tags: ['90s', 'sample', 'swing'],
    prog: [c(0, 'min7'), c(-4, 'maj7'), c(5, 'min7'), c(7, 'dom7')],
    drums: 'boombap',
    kit: 2,
    swing: 0.5,
    chordInst: 'piano',
    chordStyle: 'comp',
    bass: 'walking',
    leadInst: 'ep',
    leadStyle: 'riff',
    leadStart: 8,
    leadRhythm: [0, 0.375, 0.75, 1.5, 1.75, 2.5, 3.25],
    motif: [0, 2, 1, 3, 2, 0],
    lofi: true
  },
  {
    id: 'ambient-orbit',
    name: 'Ambient Orbit',
    genre: 'Ambient',
    family: 'cinematic',
    bpm: 60,
    bars: 8,
    keyRoot: 60,
    keyLabel: 'C 大调',
    accent: '#67e8f9',
    description: '缓慢铺底、遥远钢琴与环绕延迟，适合作为呼吸空间。',
    tags: ['drone', 'space', 'calm'],
    prog: [c(0, 'maj7'), c(-3, 'min7'), c(5, 'maj7'), c(7, 'add9')],
    drums: 'ambient',
    kit: 2,
    chordInst: 'pad',
    chordStyle: 'sustain',
    bass: 'ambient',
    leadInst: 'piano',
    leadStyle: 'sustain',
    leadStart: 0,
    leadOctave: 60,
    motif: [0, 2],
    arp: true,
    arpStart: 2
  },
  {
    id: 'waltz-nocturne',
    name: 'Waltz Nocturne',
    genre: 'Neo-classical Waltz',
    family: 'jazz',
    bpm: 90,
    num: 3,
    den: 4,
    keyRoot: 57,
    keyLabel: 'A 小调',
    accent: '#e879f9',
    description: '3/4 钢琴琶音、弦乐铺底与夜曲式旋律。',
    tags: ['3/4', 'piano', 'nocturne'],
    prog: [c(0, 'min'), c(5, 'min'), c(7, 'dom7'), c(0, 'min')],
    drums: 'waltz',
    kit: 2,
    chordInst: 'piano',
    chordStyle: 'waltz',
    bass: 'waltz',
    leadInst: 'piano',
    leadStyle: 'melody',
    leadStart: 4,
    leadOctave: 60,
    leadRhythm: [0, 0.333, 0.667, 1, 1.333, 1.667, 2, 2.333, 2.667],
    motif: [0, 2, 1, 3, 2, 1, 0, 2, 1]
  },
  {
    id: 'pop-anthem',
    name: 'Pop Anthem',
    genre: 'Pop',
    family: 'pop',
    bpm: 120,
    keyRoot: 60,
    keyLabel: 'C 大调',
    accent: '#f472b6',
    description: '明亮钢琴和弦、四拍鼓与上扬的副歌旋律。',
    tags: ['anthem', 'radio', 'bright'],
    prog: [c(0, 'maj'), c(7, 'maj'), c(9, 'min'), c(5, 'maj')],
    drums: 'pop',
    kit: 1,
    chordInst: 'piano',
    chordStyle: 'comp',
    bass: 'pop',
    leadInst: 'synth',
    leadStyle: 'melody',
    leadStart: 4,
    leadOctave: 72,
    leadRhythm: [0, 0.25, 0.375, 0.5, 0.75, 1, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.5],
    motif: [0, 2, 1, 3, 2, 1, 4, 3, 2, 1, 0, 2, 3, 1],
    arp: true,
    arpStart: 8
  },
  {
    id: 'six-eight-dream',
    name: 'Six-Eight Dream',
    genre: 'Dream Pop',
    family: 'pop',
    bpm: 92,
    num: 6,
    den: 8,
    keyRoot: 57,
    keyLabel: 'A 小调',
    accent: '#818cf8',
    description: '6/8 摆动琶音与朦胧铺底，展示复合拍号的律动。',
    tags: ['6/8', 'dreamy', 'shoegaze'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(3, 'maj'), c(-2, 'maj')],
    drums: 'sixeight',
    kit: 2,
    percussion: true,
    chordInst: 'pad',
    chordStyle: 'sustain',
    bass: 'sub',
    leadInst: 'pluck',
    leadStyle: 'arp',
    leadStart: 4,
    leadOctave: 72,
    arp: false
  },
  {
    id: 'progressive-arc',
    name: 'Progressive Arc',
    genre: 'Progressive House',
    family: 'electronic',
    bpm: 128,
    keyRoot: 48,
    keyLabel: 'C 小调',
    accent: '#60a5fa',
    description: '长线条弦乐、滚动贝斯与层层叠加的琶音推进。',
    tags: ['progressive', 'uplifting', 'arp'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(3, 'maj'), c(-2, 'maj')],
    drums: 'progressive',
    kit: 1,
    chordInst: 'pad',
    chordStyle: 'sustain',
    bass: 'rolling',
    leadInst: 'synth',
    leadStyle: 'arp',
    leadStart: 8,
    leadOctave: 72,
    leadWave: 0,
    leadCutoff: 3400,
    arp: true,
    arpStart: 4
  },
  {
    id: 'blue-monday',
    name: 'Blue Monday',
    genre: 'Blues',
    family: 'jazz',
    bpm: 84,
    bars: 12,
    keyRoot: 52,
    keyLabel: 'E 大调',
    accent: '#3b82f6',
    description: '12 小节布鲁斯、摇摆鼓组与钢琴即兴乐句。',
    tags: ['12-bar', 'shuffle', 'piano'],
    prog: [
      c(0, 'dom7'),
      c(0, 'dom7'),
      c(0, 'dom7'),
      c(0, 'dom7'),
      c(5, 'dom7'),
      c(5, 'dom7'),
      c(0, 'dom7'),
      c(0, 'dom7'),
      c(7, 'dom7'),
      c(5, 'dom7'),
      c(0, 'dom7'),
      c(7, 'dom7')
    ],
    drums: 'blues',
    kit: 2,
    swing: 0.55,
    chordInst: 'piano',
    chordStyle: 'comp',
    bass: 'blues',
    leadInst: 'piano',
    leadStyle: 'blues',
    leadStart: 2,
    leadOctave: 60,
    leadRhythm: [0, 0.1875, 0.375, 0.5625, 0.75, 0.9375],
    motif: [0, 2, 1, 3, 2, 1, 0, 2]
  },
  {
    id: 'piano-reverie',
    name: 'Piano Reverie',
    genre: 'Solo Piano',
    family: 'jazz',
    bpm: 70,
    bars: 8,
    keyRoot: 60,
    keyLabel: 'C 大调',
    accent: '#e5e7eb',
    description: '只有一架钢琴：流动的分解和弦与自由速度般的旋律。',
    tags: ['solo', 'intimate', 'rubato'],
    prog: [c(0, 'maj7'), c(-3, 'min7'), c(5, 'maj7'), c(7, 'add9')],
    drums: 'none',
    chordInst: 'piano',
    chordStyle: 'arp',
    bass: 'none',
    leadInst: 'piano',
    leadStyle: 'melody',
    leadStart: 0,
    leadOctave: 60,
    leadRhythm: [0, 0.5, 1.5, 2, 2.75, 3.5],
    motif: [0, 2, 1, 3, 2, 4, 1, 3]
  },
  {
    id: 'dub-reggae',
    name: 'Dub Reggae',
    genre: 'Dub Reggae',
    family: 'world',
    bpm: 72,
    keyRoot: 57,
    keyLabel: 'A 小调',
    accent: '#65a30d',
    description: 'One-drop 鼓、深沉低音与大量延迟的空间感。',
    tags: ['dub', 'delay', 'one-drop'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(3, 'maj'), c(-2, 'maj')],
    drums: 'reggae',
    kit: 0,
    percussion: true,
    chordInst: 'organ',
    chordStyle: 'stabs',
    bass: 'reggae',
    leadInst: 'pluck',
    leadStyle: 'riff',
    leadStart: 4,
    leadRhythm: [0, 0.5, 1.5, 2.5, 3.25],
    motif: [0, 2, 1, 3, 2],
    lofi: true
  },
  {
    id: 'disco-fever',
    name: 'Disco Fever',
    genre: 'Disco',
    family: 'pop',
    bpm: 118,
    keyRoot: 57,
    keyLabel: 'A 小调',
    accent: '#fbbf24',
    description: '四拍舞曲、弦乐切分与放克八度贝斯的复古派对。',
    tags: ['disco', 'strings', 'party'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(3, 'maj'), c(-2, 'maj')],
    drums: 'disco',
    kit: 1,
    percussion: true,
    chordInst: 'synth',
    chordStyle: 'stabs',
    bass: 'disco',
    leadInst: 'synth',
    leadStyle: 'melody',
    leadStart: 4,
    leadOctave: 72,
    leadWave: 0,
    leadCutoff: 4200,
    leadRhythm: [0, 0.125, 0.25, 0.5, 0.625, 0.75, 1.25, 1.5, 1.75, 2.25, 2.5, 3.25],
    motif: [0, 2, 1, 3, 2, 4, 1, 3],
    arp: true,
    arpStart: 8
  },
  {
    id: 'epic-trailer',
    name: 'Epic Trailer',
    genre: 'Epic Score',
    family: 'cinematic',
    bpm: 90,
    bars: 8,
    keyRoot: 62,
    keyLabel: 'D 小调',
    accent: '#ef4444',
    description: '巨大鼓组、长弦与铜管式合成主旋律的预告片配乐。',
    tags: ['trailer', 'heroic', 'drums'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(3, 'maj'), c(-2, 'maj')],
    drums: 'epic',
    kit: 2,
    chordInst: 'pad',
    chordStyle: 'sustain',
    bass: 'epic',
    leadInst: 'synth',
    leadStyle: 'sustain',
    leadStart: 0,
    leadOctave: 60,
    leadWave: 0,
    leadCutoff: 3000,
    motif: [0, 2, 1, 3]
  },
  {
    id: 'trip-hop-dust',
    name: 'Trip Hop Dust',
    genre: 'Trip Hop',
    family: 'hiphop',
    bpm: 85,
    bars: 8,
    keyRoot: 55,
    keyLabel: 'G 小调',
    accent: '#a8a29e',
    description: '尘埃感鼓组、暗色电钢与低速低音组成的深夜旅程。',
    tags: ['downtempo', 'dusty', 'moody'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(3, 'maj'), c(-2, 'maj')],
    drums: 'boombap',
    kit: 0,
    swing: 0.3,
    chordInst: 'ep',
    chordStyle: 'comp',
    bass: 'lofi',
    leadInst: 'pluck',
    leadStyle: 'riff',
    leadStart: 2,
    leadRhythm: [0, 0.75, 1.5, 2.25, 3, 3.25],
    motif: [0, 2, 1, 3, 2, 0],
    lofi: true
  },
  {
    id: 'funk-machine',
    name: 'Funk Machine',
    genre: 'Funk',
    family: 'pop',
    bpm: 108,
    keyRoot: 57,
    keyLabel: 'A 小调',
    accent: '#84cc16',
    description: '十六分音符放克贝斯、管风琴切分与吉他式拨弦。',
    tags: ['funk', 'syncopation', 'groove'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(5, 'min'), c(7, 'min')],
    drums: 'disco',
    kit: 2,
    percussion: true,
    chordInst: 'organ',
    chordStyle: 'stabs',
    bass: 'funk',
    leadInst: 'pluck',
    leadStyle: 'riff',
    leadStart: 4,
    leadRhythm: [0, 0.125, 0.25, 0.5, 0.625, 0.75, 1.25, 1.5, 1.75, 2.25, 2.5, 3.25],
    motif: [0, 2, 1, 3, 2, 1, 4, 3],
    arp: true,
    arpStart: 8
  },
  {
    id: 'synth-rock',
    name: 'Synth Rock Arena',
    genre: 'Synth Rock',
    family: 'electronic',
    bpm: 124,
    keyRoot: 52,
    keyLabel: 'E 小调',
    accent: '#f97316',
    description: '体育场式鼓组、锯齿和弦与大开大合的合成器主音。',
    tags: ['arena', 'saw', 'anthem'],
    prog: [c(0, 'min'), c(-4, 'maj'), c(3, 'maj'), c(-2, 'maj')],
    drums: 'progressive',
    kit: 1,
    chordInst: 'synth',
    chordStyle: 'stabs',
    bass: 'pop',
    leadInst: 'synth',
    leadStyle: 'melody',
    leadStart: 4,
    leadOctave: 72,
    leadWave: 0,
    leadCutoff: 4800,
    leadRhythm: [0, 0.25, 0.5, 0.75, 1.25, 1.5, 2, 2.25, 2.75, 3, 3.5],
    motif: [0, 2, 1, 3, 2, 4, 3, 1],
    arp: true,
    arpStart: 8
  },
  {
    id: 'lofi-jazz',
    name: 'Late Night Jazz',
    genre: 'Lo-Fi Jazz',
    family: 'jazz',
    bpm: 80,
    keyRoot: 60,
    keyLabel: 'C 大调',
    accent: '#fcd34d',
    description: '柔和刷鼓、行走贝斯与带磁带噪点的爵士钢琴。',
    tags: ['jazz', 'late night', 'brushes'],
    prog: [c(0, 'maj7'), c(2, 'min7'), c(-3, 'min7'), c(-5, 'dom7')],
    drums: 'bossa',
    kit: 2,
    percussion: true,
    chordInst: 'piano',
    chordStyle: 'comp',
    bass: 'walking',
    leadInst: 'piano',
    leadStyle: 'melody',
    leadStart: 4,
    leadOctave: 60,
    leadRhythm: [0, 0.375, 0.75, 1.5, 2.25, 2.75],
    motif: [0, 2, 1, 3, 2, 0],
    lofi: true
  }
];

/* -------------------------------------------------------------------------- */
/*                                   library                                  */
/* -------------------------------------------------------------------------- */

const NEON_META: DemoMeta = {
  id: 'neon-nights',
  name: 'Neon Nights',
  genre: 'Synthwave',
  family: 'electronic',
  bpm: 100,
  meter: '4/4',
  bars: 8,
  keyLabel: 'A 小调',
  description: '经典合成器浪潮：鼓组、Sub Bass、暖 Pad 与拨弦旋律。',
  tags: ['retro', 'analog', 'night drive'],
  accent: '#ff6b8b',
  tracks: 4,
  seconds: 19
};

function countTracks(spec: DemoSpec): number {
  let n = 1; // chords
  if (spec.drums && spec.drums !== 'none') n++;
  if (spec.percussion) n++;
  if (spec.bass && spec.bass !== 'none') n++;
  if (spec.leadInst && spec.leadStyle) n++;
  if (spec.arp) n++;
  return n;
}

export const DEMO_LIBRARY: DemoMeta[] = [
  NEON_META,
  ...SPECS.map((s) => {
    const num = s.num ?? 4;
    const den = s.den ?? 4;
    const bars = s.bars ?? 16;
    return {
      id: s.id,
      name: s.name,
      genre: s.genre,
      family: s.family,
      bpm: s.bpm,
      meter: `${num}/${den}`,
      bars,
      keyLabel: s.keyLabel,
      description: s.description,
      tags: s.tags,
      accent: s.accent,
      tracks: countTracks(s),
      seconds: Math.round((bars * barLengthBeats(num, den) * 60) / s.bpm)
    };
  })
];

export const DEFAULT_DEMO_ID = 'neon-nights';

export function createDemoProject(demoId: string = DEFAULT_DEMO_ID): Project {
  if (demoId === 'neon-nights') return neonProject();
  const spec = SPECS.find((s) => s.id === demoId);
  return spec ? buildDemo(spec) : neonProject();
}

function neonProject(): Project {
  const legacy = createNeonNightsDemo();
  legacy.name = 'Neon Nights';
  return legacy;
}
