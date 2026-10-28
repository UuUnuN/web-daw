export type TrackType = 'audio' | 'instrument' | 'drum';

export type EffectType =
  | 'eq'
  | 'compressor'
  | 'reverb'
  | 'delay'
  | 'chorus'
  | 'distortion'
  | 'filter'
  | 'gain'
  | 'pan'
  | 'limiter';

export interface EffectInstance {
  id: string;
  type: EffectType;
  enabled: boolean;
  params: Record<string, number>;
}

export interface Note {
  id: string;
  pitch: number;
  /** beats, relative to clip content origin */
  start: number;
  /** beats */
  length: number;
  /** 1..127 */
  velocity: number;
}

export interface BaseClip {
  id: string;
  name: string;
  /** absolute beats on the timeline */
  start: number;
  /** beats */
  length: number;
  /** beats trimmed from the beginning of the content */
  offset: number;
  loop: boolean;
  muted: boolean;
  color?: string;
}

export interface AudioClip extends BaseClip {
  kind: 'audio';
  assetId: string;
  /** linear gain multiplier */
  gain: number;
  /** -1..1 */
  pan: number;
  /** seconds */
  fadeIn: number;
  /** seconds */
  fadeOut: number;
  reverse: boolean;
}

export interface MidiClip extends BaseClip {
  kind: 'midi';
  notes: Note[];
}

export type Clip = AudioClip | MidiClip;

export interface Track {
  id: string;
  name: string;
  type: TrackType;
  color: string;
  /** 0..1.5 */
  volume: number;
  /** -1..1 */
  pan: number;
  mute: boolean;
  solo: boolean;
  armed: boolean;
  height: number;
  instrument: string;
  instrumentParams: Record<string, number>;
  /** output routing: to master bus, or silent */
  output?: 'master' | 'none';
  effects: EffectInstance[];
  clips: Clip[];
}

export interface MasterBus {
  volume: number;
  effects: EffectInstance[];
}

export interface LoopRange {
  enabled: boolean;
  start: number;
  end: number;
}

export interface Project {
  version: number;
  id: string;
  name: string;
  bpm: number;
  timeSigNum: number;
  timeSigDen: number;
  tracks: Track[];
  master: MasterBus;
  loop: LoopRange;
  lengthBars: number;
  createdAt: number;
  updatedAt: number;
}

export interface AssetMeta {
  id: string;
  name: string;
  kind: 'audio' | 'midi';
  duration: number;
  sampleRate: number;
  channels: number;
  size: number;
  mime?: string;
  addedAt: number;
}

export interface MidiFileTrack {
  name: string;
  notes: { pitch: number; start: number; length: number; velocity: number }[];
}

export interface MidiFileData {
  name: string;
  bpm?: number;
  timeSigNum?: number;
  timeSigDen?: number;
  tracks: MidiFileTrack[];
}

export const TRACK_COLORS = [
  '#4f8cff',
  '#2ee6c0',
  '#ff6b8b',
  '#ffb347',
  '#a78bfa',
  '#4dd4ff',
  '#f472b6',
  '#9ae66e',
  '#f97316',
  '#38bdf8'
];

export const TRACK_TYPE_LABEL: Record<TrackType, string> = {
  audio: '音频',
  instrument: '乐器',
  drum: '鼓组'
};

export const DEFAULT_TRACK_HEIGHT = 88;

export function isAudioClip(c: Clip): c is AudioClip {
  return c.kind === 'audio';
}

export function isMidiClip(c: Clip): c is MidiClip {
  return c.kind === 'midi';
}
