import type {
  AudioClip,
  Clip,
  EffectInstance,
  EffectType,
  MidiClip,
  Note,
  Project,
  Track,
  TrackType
} from '../types';
import { EFFECTS } from '../audio/effects';
import { TRACK_COLORS } from '../types';
import { uid } from '../utils/misc';
import { instrumentDefaultParams } from '../audio/instruments';
import { PROJECT_VERSION } from '../state/factory';

export const PROJECT_FILE_FORMAT = 'webdaw-project';

export interface ProjectFileAsset {
  id: string;
  name: string;
  mime: string;
  data: string;
}

export interface ProjectFile {
  format: string;
  version: number;
  exportedAt: number;
  project: Project;
  assets: ProjectFileAsset[];
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const num = (v: unknown, def: number, min: number, max: number): number =>
  typeof v === 'number' && isFinite(v) ? Math.min(max, Math.max(min, v)) : def;

const str = (v: unknown, def: string, maxLen = 200): string =>
  typeof v === 'string' && v.trim().length > 0 ? v.slice(0, maxLen) : def;

const bool = (v: unknown, def: boolean): boolean => (typeof v === 'boolean' ? v : def);

function sanitizeEffect(raw: unknown): EffectInstance | null {
  if (!isObj(raw)) return null;
  const type = raw.type as EffectType;
  if (!type || !EFFECTS[type]) return null;
  const def = EFFECTS[type];
  const params: Record<string, number> = {};
  for (const p of def.params) {
    params[p.key] = num((raw.params as Record<string, unknown>)?.[p.key], p.default, p.min, p.max);
  }
  return {
    id: str(raw.id, uid('fx'), 64),
    type,
    enabled: bool(raw.enabled, true),
    params
  };
}

function sanitizeNote(raw: unknown): Note | null {
  if (!isObj(raw)) return null;
  const pitch = Math.round(num(raw.pitch, 60, 0, 127));
  const start = num(raw.start, 0, 0, 100000);
  const length = num(raw.length, 0.25, 0.01, 10000);
  const velocity = Math.round(num(raw.velocity, 100, 1, 127));
  return { id: str(raw.id, uid('note'), 64), pitch, start, length, velocity };
}

function sanitizeClip(raw: unknown): Clip | null {
  if (!isObj(raw)) return null;
  const kind = raw.kind;
  if (kind !== 'audio' && kind !== 'midi') return null;
  const base = {
    id: str(raw.id, uid('clip'), 64),
    name: str(raw.name, kind === 'audio' ? '音频片段' : 'MIDI 片段'),
    start: num(raw.start, 0, 0, 100000),
    length: num(raw.length, 1, 0.01, 100000),
    offset: num(raw.offset, 0, 0, 100000),
    loop: bool(raw.loop, false),
    muted: bool(raw.muted, false),
    color: typeof raw.color === 'string' ? raw.color.slice(0, 20) : undefined
  };
  if (kind === 'audio') {
    const assetId = str(raw.assetId, '');
    if (!assetId) return null;
    const clip: AudioClip = {
      ...base,
      kind: 'audio',
      assetId,
      gain: num(raw.gain, 1, 0, 4),
      pan: num(raw.pan, 0, -1, 1),
      fadeIn: num(raw.fadeIn, 0.005, 0, 30),
      fadeOut: num(raw.fadeOut, 0.01, 0, 30),
      reverse: bool(raw.reverse, false)
    };
    return clip;
  }
  const notesRaw = Array.isArray(raw.notes) ? raw.notes.slice(0, 20000) : [];
  const notes = notesRaw.map(sanitizeNote).filter((n): n is Note => !!n);
  const clip: MidiClip = { ...base, kind: 'midi', notes };
  return clip;
}

function sanitizeTrack(raw: unknown, index: number): Track | null {
  if (!isObj(raw)) return null;
  const typeRaw = raw.type;
  const type: TrackType =
    typeRaw === 'audio' || typeRaw === 'instrument' || typeRaw === 'drum' ? typeRaw : 'instrument';
  const instrument = type === 'drum' ? 'drums' : str(raw.instrument, 'piano', 40);
  const effectsRaw = Array.isArray(raw.effects) ? raw.effects.slice(0, 12) : [];
  const effects = effectsRaw.map(sanitizeEffect).filter((e): e is EffectInstance => !!e);
  const clipsRaw = Array.isArray(raw.clips) ? raw.clips.slice(0, 500) : [];
  const clips = clipsRaw.map(sanitizeClip).filter((c): c is Clip => !!c);
  const paramsRaw = isObj(raw.instrumentParams) ? raw.instrumentParams : {};
  const instrumentParams: Record<string, number> = instrumentDefaultParams(instrument);
  for (const [k, v] of Object.entries(paramsRaw)) {
    if (typeof v === 'number' && isFinite(v)) instrumentParams[k] = v;
  }
  return {
    id: str(raw.id, uid('trk'), 64),
    name: str(raw.name, `轨道 ${index + 1}`, 80),
    type,
    color: typeof raw.color === 'string' ? raw.color : TRACK_COLORS[index % TRACK_COLORS.length],
    volume: num(raw.volume, 0.8, 0, 1.6),
    pan: num(raw.pan, 0, -1, 1),
    mute: bool(raw.mute, false),
    solo: bool(raw.solo, false),
    armed: bool(raw.armed, false),
    height: num(raw.height, 88, 48, 260),
    instrument,
    instrumentParams,
    effects,
    clips
  };
}

/** Validate & normalize an unknown project payload. Throws on structurally invalid data. */
export function sanitizeProject(raw: unknown): Project {
  if (!isObj(raw)) throw new Error('工程数据无效：根节点不是对象');
  if (!Array.isArray(raw.tracks)) throw new Error('工程数据无效：缺少轨道列表');
  if (raw.tracks.length > 200) throw new Error('工程轨道数量超出限制（最多 200 轨）');
  const now = Date.now();
  const tracks = raw.tracks.map(sanitizeTrack).filter((t): t is Track => !!t);
  const masterRaw = isObj(raw.master) ? raw.master : {};
  const effectsRaw = Array.isArray(masterRaw.effects) ? masterRaw.effects.slice(0, 8) : [];
  const masterEffects = effectsRaw.map(sanitizeEffect).filter((e): e is EffectInstance => !!e);
  const loopRaw = isObj(raw.loop) ? raw.loop : {};
  const rawLoopStart = num(loopRaw.start, 0, 0, 100000);
  const rawLoopEnd = num(loopRaw.end, 16, 0.25, 100000);
  const numVal = Math.round(num(raw.timeSigNum, 4, 1, 16));
  const denRaw = Math.round(num(raw.timeSigDen, 4, 1, 16));
  const den = [1, 2, 4, 8, 16].includes(denRaw) ? denRaw : 4;
  return {
    version: PROJECT_VERSION,
    id: str(raw.id, uid('proj'), 80),
    name: str(raw.name, '导入的工程', 120),
    bpm: num(raw.bpm, 120, 20, 300),
    timeSigNum: numVal,
    timeSigDen: den,
    tracks,
    master: {
      volume: num(masterRaw.volume, 0.85, 0, 1.5),
      effects: masterEffects
    },
    loop: {
      enabled: bool(loopRaw.enabled, false),
      start: rawLoopStart,
      end: Math.max(rawLoopStart + 0.5, rawLoopEnd)
    },
    lengthBars: Math.round(num(raw.lengthBars, 32, 1, 2048)),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now
  };
}

export function projectToFile(project: Project, assets: ProjectFileAsset[]): Blob {
  const file: ProjectFile = {
    format: PROJECT_FILE_FORMAT,
    version: PROJECT_VERSION,
    exportedAt: Date.now(),
    project,
    assets
  };
  return new Blob([JSON.stringify(file)], { type: 'application/json' });
}

export interface ParsedProjectFile {
  project: Project;
  assets: { id: string; name: string; mime: string; raw: ArrayBuffer }[];
}

export async function parseProjectFile(file: File): Promise<ParsedProjectFile> {
  const text = await file.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('工程文件不是有效的 JSON，可能已损坏');
  }
  if (!isObj(json)) throw new Error('工程文件格式无效');
  let projectRaw: unknown = json.project ?? json;
  if (isObj(json) && json.format && json.format !== PROJECT_FILE_FORMAT) {
    throw new Error('无法识别的工程文件格式');
  }
  if (isObj(projectRaw) && typeof (projectRaw as Record<string, unknown>).version === 'number') {
    const v = (projectRaw as Record<string, unknown>).version as number;
    if (v > PROJECT_VERSION) {
      throw new Error('该工程由更高版本的 Web DAW 创建，请升级后再打开');
    }
  }
  const project = sanitizeProject(projectRaw);
  const assetsRaw = Array.isArray(json.assets) ? json.assets : [];
  const assets: ParsedProjectFile['assets'] = [];
  for (const a of assetsRaw.slice(0, 200)) {
    if (!isObj(a) || typeof a.data !== 'string' || typeof a.id !== 'string') continue;
    try {
      const binary = atob(a.data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      assets.push({
        id: a.id,
        name: str(a.name, '音频资源', 120),
        mime: str(a.mime, 'audio/wav', 60),
        raw: bytes.buffer
      });
    } catch {
      // skip corrupted asset entry
    }
  }
  return { project, assets };
}
