import { create } from 'zustand';
import { produce, type Draft } from 'immer';
import type {
  AssetMeta,
  AudioClip,
  Clip,
  MidiClip,
  Note,
  Project,
  Track,
  TrackType
} from '../types';
import { uid } from '../utils/misc';
import {
  createEmptyProject,
  makeAudioClip,
  makeMidiClip,
  makeTrack,
  projectEndBeat
} from './factory';
import { createDemoProject } from './demos';
import { engine } from '../audio/engine';
import { recorder } from '../audio/recorder';
import { decodeAudioData } from '../audio/decode';
import {
  getBuffer,
  getRaw,
  hasBuffer,
  registerBuffer,
  setRaw
} from '../audio/assets';
import {
  deleteAssetRecord,
  deleteProjectRecord,
  getMeta,
  hasAssetRecord,
  listProjectRecords,
  loadAssetRecord,
  loadProjectRecord,
  saveAssetRecord,
  saveProjectRecord,
  setMeta
} from '../persistence/db';
import { parseProjectFile, projectToFile, sanitizeProject } from '../persistence/projectIO';
import { renderProject } from '../audio/exporter';
import { encodeMp3, type Mp3Bitrate } from '../audio/mp3';
import { arrayBufferToBase64, downloadBlob, encodeWav } from '../utils/wav';
import { parseMidi } from '../midi/midiFile';
import { beginMidiTake, cancelMidiTake, endMidiTake, isMidiTaking } from '../midi/live';

export type ViewMode = 'arrange' | 'piano' | 'mixer' | 'drums' | 'audio' | 'instrument';

export interface MenuItem {
  label: string;
  action?: () => void;
  shortcut?: string;
  danger?: boolean;
  separator?: boolean;
  disabled?: boolean;
}

export interface UIState {
  view: ViewMode;
  browserOpen: boolean;
  browserTab: string;
  browserWidth: number;
  zoom: number;
  snap: number;
  metronome: boolean;
  metronomeVolume: number;
  selectedTrackId: string | null;
  selectedClipIds: string[];
  selectedNoteIds: string[];
  editingClipId: string | null;
  followPlayhead: boolean;
  showEffects: boolean;
  effectsTrackId: string | null;
  monitorInput: boolean;
  recordingActive: boolean;
  exportDialogOpen: boolean;
  openDialogOpen: boolean;
  demoDialogOpen: boolean;
  midiDialogOpen: boolean;
  scaleRoot: number;
  scaleName: string;
  noteLength: number;
  velocityDefault: number;
  contextMenu: { x: number; y: number; items: MenuItem[] } | null;
  welcome: boolean;
}

export interface ExportState {
  active: boolean;
  progress: number;
  message: string;
  error: string | null;
}

export interface ToastItem {
  id: string;
  text: string;
  kind: 'info' | 'success' | 'error';
}

export interface ExportRequest {
  range: 'project' | 'loop' | 'custom';
  startBeat?: number;
  endBeat?: number;
  sampleRate: number;
  bitDepth: 16 | 24;
  format: 'wav' | 'mp3';
  bitrate: Mp3Bitrate;
}

interface UpdateOptions {
  history?: boolean;
  coalesce?: string;
}

export interface DAWState {
  project: Project;
  assets: AssetMeta[];
  past: Project[];
  future: Project[];
  gestureBase: Project | null;
  lastCoalesce: string;
  lastCoalesceAt: number;
  dirty: boolean;
  saving: boolean;
  lastSavedAt: number | null;
  ready: boolean;
  ui: UIState;
  toasts: ToastItem[];
  exportState: ExportState;
  updateProject: (recipe: (draft: Draft<Project>) => void, opts?: UpdateOptions) => void;
  beginGesture: () => void;
  endGesture: (label?: string) => void;
  undo: () => void;
  redo: () => void;
  setUI: (patch: Partial<UIState>) => void;
  toast: (text: string, kind?: ToastItem['kind']) => void;
  dismissToast: (id: string) => void;
  openMenu: (x: number, y: number, items: MenuItem[]) => void;
  closeMenu: () => void;
  addTrack: (type: TrackType, opts?: Partial<Track>) => string;
  removeTrack: (trackId: string) => void;
  duplicateTrack: (trackId: string) => void;
  moveTrack: (from: number, to: number) => void;
  armTrack: (trackId: string) => void;
  addClip: (trackId: string, clip: Clip) => void;
  deleteClips: (ids: string[]) => void;
  duplicateClips: (ids: string[], delta?: number) => void;
  splitClip: (clipId: string, beat: number) => void;
  copyClips: (ids: string[]) => void;
  pasteClips: () => void;
  copyNotes: (notes: Note[]) => void;
  pasteNotes: (clipId: string, atBeat: number) => void;
  selectAllClips: () => void;
  createDrumClip: (trackId: string, clip: MidiClip) => void;
  importAudioFiles: (files: File[], target?: { trackId?: string; beat?: number }) => Promise<void>;
  importMidiFiles: (files: File[], atBeat?: number) => Promise<void>;
  startRecording: () => Promise<void>;
  stopRecording: () => Promise<void>;
  cancelRecording: () => void;
  newProject: (withDemo?: boolean, demoId?: string) => void;
  loadDemo: (demoId?: string) => void;
  initApp: () => Promise<void>;
  saveProject: (auto?: boolean) => Promise<void>;
  saveProjectAs: () => Promise<void>;
  loadProjectById: (id: string) => Promise<void>;
  refreshSaveList: () => Promise<{ id: string; name: string; updatedAt: number }[]>;
  deleteSave: (id: string) => Promise<void>;
  exportProjectFile: (includeAssets: boolean) => void;
  importProjectFile: (file: File) => Promise<void>;
  exportAudio: (req: ExportRequest) => Promise<void>;
  setExportState: (patch: Partial<ExportState>) => void;
  toggleMetronome: () => void;
}

let clipClipboard: { trackId: string; clip: Clip }[] = [];
let noteClipboard: Note[] = [];
let recordingTrackId: string | null = null;
let recordStartBeat = 0;

function sanitizeFileName(name: string): string {
  return (name || 'project').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
}

export function collectAssetIds(project: Project): string[] {
  const ids = new Set<string>();
  for (const t of project.tracks) {
    for (const c of t.clips) {
      if (c.kind === 'audio' && c.assetId) ids.add(c.assetId);
    }
  }
  return [...ids];
}

function cloneClip(clip: Clip, startShift = 0): Clip {
  if (clip.kind === 'audio') {
    return {
      ...clip,
      id: uid('clip'),
      start: Math.max(0, clip.start + startShift)
    };
  }
  return {
    ...clip,
    id: uid('clip'),
    start: Math.max(0, clip.start + startShift),
    notes: clip.notes.map((n) => ({ ...n, id: uid('note') }))
  };
}

const initialProject = createEmptyProject('Untitled Project');

export const useDAW = create<DAWState>()((set, get) => ({
  project: initialProject,
  assets: [],
  past: [],
  future: [],
  gestureBase: null,
  lastCoalesce: '',
  lastCoalesceAt: 0,
  dirty: false,
  saving: false,
  lastSavedAt: null,
  ready: false,
  toasts: [],
  exportState: { active: false, progress: 0, message: '', error: null },
  ui: {
    view: 'arrange',
    browserOpen: true,
    browserTab: 'audio',
    browserWidth: 258,
    zoom: 26,
    snap: 1,
    metronome: false,
    metronomeVolume: 0.6,
    selectedTrackId: initialProject.tracks[0]?.id ?? null,
    selectedClipIds: [],
    selectedNoteIds: [],
    editingClipId: null,
    followPlayhead: true,
    showEffects: false,
    effectsTrackId: null,
    monitorInput: false,
    recordingActive: false,
    exportDialogOpen: false,
    openDialogOpen: false,
    demoDialogOpen: false,
    midiDialogOpen: false,
    scaleRoot: 0,
    scaleName: '小调',
    noteLength: 1,
    velocityDefault: 100,
    contextMenu: null,
    welcome: false
  },

  updateProject: (recipe, opts = {}) => {
    const state = get();
    const next = produce(state.project, recipe);
    if (next === state.project) return;
    const now = Date.now();
    let past = state.past;
    let lastCoalesce = state.lastCoalesce;
    if (opts.history !== false) {
      const key = opts.coalesce ?? '';
      const coalesced =
        key !== '' && state.lastCoalesce === key && now - state.lastCoalesceAt < 900;
      if (!coalesced) past = [...state.past, state.project].slice(-80);
      lastCoalesce = key;
    }
    set({
      project: next,
      past,
      future: [],
      dirty: true,
      lastCoalesce,
      lastCoalesceAt: now
    });
  },

  beginGesture: () => set({ gestureBase: get().project }),

  endGesture: () => {
    const s = get();
    if (!s.gestureBase) return;
    if (s.gestureBase !== s.project) {
      set({
        past: [...s.past, s.gestureBase].slice(-80),
        future: [],
        gestureBase: null,
        dirty: true
      });
    } else {
      set({ gestureBase: null });
    }
  },

  undo: () => {
    const s = get();
    if (s.past.length === 0) {
      get().toast('没有可撤销的操作');
      return;
    }
    const prev = s.past[s.past.length - 1];
    set({
      project: prev,
      ui: { ...s.ui, selectedNoteIds: [] },
      past: s.past.slice(0, -1),
      future: [s.project, ...s.future].slice(0, 80),
      gestureBase: null,
      dirty: true
    });
  },

  redo: () => {
    const s = get();
    if (s.future.length === 0) {
      get().toast('没有可重做的操作');
      return;
    }
    const next = s.future[0];
    set({
      project: next,
      past: [...s.past, s.project].slice(-80),
      ui: { ...s.ui, selectedNoteIds: [] },
      future: s.future.slice(1),
      gestureBase: null,
      dirty: true
    });
  },

  setUI: (patch) => set((s) => ({ ui: { ...s.ui, ...patch } })),

  toast: (text, kind = 'info') => {
    const id = uid('toast');
    set((s) => ({ toasts: [...s.toasts, { id, text, kind }].slice(-4) }));
    window.setTimeout(
      () => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
      kind === 'error' ? 6000 : 3400
    );
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  openMenu: (x, y, items) => set((s) => ({ ui: { ...s.ui, contextMenu: { x, y, items } } })),
  closeMenu: () => set((s) => ({ ui: { ...s.ui, contextMenu: null } })),

  addTrack: (type, opts = {}) => {
    const id = uid('trk');
    get().updateProject((p) => {
      const index = p.tracks.length;
      const track = makeTrack(
        type,
        { ...opts, id, name: opts.name ?? defaultTrackName(p.tracks, type) },
        index
      );
      p.tracks.push(track);
      p.lengthBars = Math.max(p.lengthBars, 32);
    });
    set((s) => ({ ui: { ...s.ui, selectedTrackId: id } }));
    return id;
  },

  removeTrack: (trackId) => {
    const state = get();
    const track = state.project.tracks.find((t) => t.id === trackId);
    if (!track) return;
    get().updateProject((p) => {
      p.tracks = p.tracks.filter((t) => t.id !== trackId);
    });
    const remaining = get().project.tracks;
    set((s) => ({
      ui: {
        ...s.ui,
        selectedTrackId:
          s.ui.selectedTrackId === trackId ? remaining[0]?.id ?? null : s.ui.selectedTrackId,
        selectedClipIds: s.ui.selectedClipIds.filter(
          (id) => !track.clips.some((c) => c.id === id)
        ),
        editingClipId: track.clips.some((c) => c.id === s.ui.editingClipId)
          ? null
          : s.ui.editingClipId,
        effectsTrackId: s.ui.effectsTrackId === trackId ? null : s.ui.effectsTrackId
      }
    }));
  },

  duplicateTrack: (trackId) => {
    const src = get().project.tracks.find((t) => t.id === trackId);
    if (!src) return;
    const newId = uid('trk');
    get().updateProject((p) => {
      const index = p.tracks.findIndex((t) => t.id === trackId);
      const copy: Track = {
        ...src,
        id: newId,
        name: `${src.name} 副本`,
        solo: false,
        armed: false,
        effects: src.effects.map((e) => ({ ...e, id: uid('fx'), params: { ...e.params } })),
        instrumentParams: { ...src.instrumentParams },
        clips: src.clips.map((c) => cloneClip(c))
      };
      p.tracks.splice(index + 1, 0, copy);
    });
    set((s) => ({ ui: { ...s.ui, selectedTrackId: newId } }));
  },

  moveTrack: (from, to) => {
    get().updateProject((p) => {
      if (from < 0 || from >= p.tracks.length) return;
      const [moved] = p.tracks.splice(from, 1);
      p.tracks.splice(Math.max(0, Math.min(p.tracks.length, to)), 0, moved);
    });
  },

  armTrack: (trackId) => {
    get().updateProject((p) => {
      const target = p.tracks.find((t) => t.id === trackId);
      if (!target) return;
      const next = !target.armed;
      if (target.type === 'audio' && next) {
        for (const t of p.tracks) if (t.type === 'audio') t.armed = false;
      }
      target.armed = next;
    });
  },

  addClip: (trackId, clip) => {
    get().updateProject((p) => {
      const track = p.tracks.find((t) => t.id === trackId);
      if (!track) return;
      track.clips.push(clip);
      const barLen = (p.timeSigNum * 4) / Math.max(1, p.timeSigDen);
      p.lengthBars = Math.max(p.lengthBars, Math.ceil((clip.start + clip.length) / barLen) + 4);
    });
    set((s) => ({
      ui: {
        ...s.ui,
        selectedClipIds: [clip.id],
        selectedTrackId: trackId,
        editingClipId: clip.kind === 'midi' ? clip.id : s.ui.editingClipId
      }
    }));
  },

  deleteClips: (ids) => {
    if (ids.length === 0) return;
    get().updateProject((p) => {
      for (const t of p.tracks) t.clips = t.clips.filter((c) => !ids.includes(c.id));
    });
    set((s) => ({
      ui: {
        ...s.ui,
        selectedClipIds: s.ui.selectedClipIds.filter((id) => !ids.includes(id)),
        editingClipId: ids.includes(s.ui.editingClipId ?? '') ? null : s.ui.editingClipId
      }
    }));
  },

  duplicateClips: (ids, delta) => {
    const state = get();
    if (ids.length === 0) return;
    const all: { trackId: string; clip: Clip }[] = [];
    for (const t of state.project.tracks) for (const c of t.clips) all.push({ trackId: t.id, clip: c });
    const selected = all.filter((x) => ids.includes(x.clip.id));
    if (selected.length === 0) return;
    const minStart = Math.min(...selected.map((x) => x.clip.start));
    const maxEnd = Math.max(...selected.map((x) => x.clip.start + x.clip.length));
    const barLen = (state.project.timeSigNum * 4) / Math.max(1, state.project.timeSigDen);
    const shift = delta ?? Math.max(barLen, maxEnd - minStart);
    const newIds: string[] = [];
    get().updateProject((p) => {
      for (const { trackId, clip } of selected) {
        const track = p.tracks.find((t) => t.id === trackId);
        if (!track) continue;
        const copy = cloneClip(clip, shift);
        track.clips.push(copy);
        newIds.push(copy.id);
      }
    });
    set((s) => ({ ui: { ...s.ui, selectedClipIds: newIds } }));
  },

  splitClip: (clipId, beat) => {
    const state = get();
    let found: { track: Track; clip: Clip } | null = null;
    for (const t of state.project.tracks) {
      const c = t.clips.find((x) => x.id === clipId);
      if (c) found = { track: t, clip: c };
    }
    if (!found) return;
    const { clip } = found;
    if (beat <= clip.start + 0.01 || beat >= clip.start + clip.length - 0.01) {
      get().toast('分割点必须位于片段内部');
      return;
    }
    const spb = 60 / state.project.bpm;
    const trackId = found.track.id;
    const second = cloneClip(clip, beat - clip.start);
    second.length = clip.start + clip.length - beat;
    if (clip.kind === 'audio') {
      second.offset = clip.offset + (beat - clip.start) * spb;
    } else {
      second.offset = clip.offset + (beat - clip.start);
    }
    get().updateProject((p) => {
      const track = p.tracks.find((t) => t.id === trackId);
      if (!track) return;
      const target = track.clips.find((c) => c.id === clipId);
      if (!target) return;
      target.length = beat - target.start;
      track.clips.push(second);
    });
    set((s) => ({ ui: { ...s.ui, selectedClipIds: [second.id] } }));
    get().toast('片段已在播放头处分割', 'success');
  },

  copyClips: (ids) => {
    const state = get();
    clipClipboard = [];
    for (const t of state.project.tracks) {
      for (const c of t.clips) {
        if (ids.includes(c.id)) clipClipboard.push({ trackId: t.id, clip: JSON.parse(JSON.stringify(c)) });
      }
    }
    if (clipClipboard.length > 0) {
      get().toast(`已复制 ${clipClipboard.length} 个片段`);
    }
  },

  pasteClips: () => {
    if (clipClipboard.length === 0) {
      get().toast('剪贴板为空');
      return;
    }
    const state = get();
    const at = engine.position();
    const minStart = Math.min(...clipClipboard.map((x) => x.clip.start));
    const newIds: string[] = [];
    get().updateProject((p) => {
      for (const item of clipClipboard) {
        let track = p.tracks.find((t) => t.id === item.trackId);
        if (!track) {
          track = p.tracks.find((t) =>
            item.clip.kind === 'audio' ? t.type === 'audio' : t.type !== 'audio'
          );
        }
        if (!track) continue;
        const copy = cloneClip(item.clip, at - minStart);
        if (copy.kind === 'midi' && track.type === 'audio') continue;
        track.clips.push(copy);
        newIds.push(copy.id);
      }
    });
    set((s) => ({ ui: { ...s.ui, selectedClipIds: newIds } }));
    get().toast(`已粘贴 ${newIds.length} 个片段`);
  },

  copyNotes: (notes) => {
    noteClipboard = notes.map((n) => ({ ...n }));
    get().toast(`已复制 ${notes.length} 个音符`);
  },

  pasteNotes: (clipId, atBeat) => {
    if (noteClipboard.length === 0) return;
    const newIds: string[] = [];
    get().updateProject((p) => {
      for (const t of p.tracks) {
        const clip = t.clips.find((c) => c.id === clipId);
        if (!clip || clip.kind !== 'midi') continue;
        const minStart = Math.min(...noteClipboard.map((n) => n.start));
        for (const n of noteClipboard) {
          const note: Note = {
            ...n,
            id: uid('note'),
            start: Math.max(0, atBeat + (n.start - minStart))
          };
          clip.notes.push(note);
          newIds.push(note.id);
        }
      }
    });
    set((s) => ({ ui: { ...s.ui, selectedNoteIds: newIds } }));
  },

  selectAllClips: () => {
    const state = get();
    const ids: string[] = [];
    for (const t of state.project.tracks) {
      for (const c of t.clips) ids.push(c.id);
    }
    const first = state.project.tracks.find((t) => t.clips.length > 0);
    set((s) => ({
      ui: {
        ...s.ui,
        selectedClipIds: ids,
        selectedTrackId: first?.id ?? s.ui.selectedTrackId
      }
    }));
  },

  createDrumClip: (trackId, clip) => {
    get().addClip(trackId, clip);
    set((s) => ({ ui: { ...s.ui, selectedClipIds: [clip.id], selectedTrackId: trackId } }));
  },

  importAudioFiles: async (files, target) => {
    const state = get();
    if (files.length === 0) return;
    const project = state.project;
    try {
      await engine.ensure(project);
    } catch (err) {
      get().toast((err as Error).message, 'error');
      return;
    }
    let imported = 0;
    for (const file of files) {
      if (!/\.(wav|mp3|ogg|m4a|aac|flac|webm|opus|aiff?)$/i.test(file.name)) {
        get().toast(`不支持的音频格式：${file.name}（请使用 WAV / MP3 / OGG / M4A）`, 'error');
        continue;
      }
      try {
        const raw = await file.arrayBuffer();
        if (raw.byteLength === 0) throw new Error('文件为空');
        const buffer = await decodeAudioData(raw);
        if (buffer.duration < 0.02) throw new Error('音频时长过短');
        const id = uid('asset');
        registerBuffer(id, buffer, raw);
        const meta: AssetMeta = {
          id,
          name: file.name,
          kind: 'audio',
          duration: buffer.duration,
          sampleRate: buffer.sampleRate,
          channels: buffer.numberOfChannels,
          size: file.size,
          mime: file.type || 'audio/wav',
          addedAt: Date.now()
        };
        set((s) => ({ assets: [...s.assets, meta] }));
        const bpm = get().project.bpm;
        const lengthBeats = Math.max(0.25, (buffer.duration * bpm) / 60);
        let trackId = target?.trackId ?? get().ui.selectedTrackId;
        let track = get().project.tracks.find((t) => t.id === trackId);
        if (!track || track.type !== 'audio') {
          trackId = get().addTrack('audio', { name: '音频轨' });
        }
        const startBeat = Math.max(0, target?.beat ?? engine.position());
        const clip = makeAudioClip(file.name, id, startBeat, lengthBeats, { name: file.name });
        get().addClip(trackId!, clip);
        imported++;
      } catch (err) {
        const msg = (err as Error).message || '未知错误';
        get().toast(`无法导入 ${file.name}：音频解码失败（${msg}）`, 'error');
      }
    }
    if (imported > 0) {
      get().toast(`已导入 ${imported} 个音频片段`, 'success');
    }
  },

  importMidiFiles: async (files, atBeat) => {
    let importedTracks = 0;
    for (const file of files) {
      try {
        const raw = await file.arrayBuffer();
        const midi = parseMidi(raw, file.name);
        const startBase = Math.max(0, atBeat ?? engine.position());
        const perFile = midi.tracks.slice(0, 8);
        get().updateProject((p) => {
          for (const mt of perFile) {
            const maxEnd = mt.notes.reduce((m, n) => Math.max(m, n.start + n.length), 0);
            const barLen = (p.timeSigNum * 4) / Math.max(1, p.timeSigDen);
            const length = Math.max(barLen, Math.ceil(maxEnd / barLen) * barLen);
            const notes: Note[] = mt.notes.map((n) => ({
              id: uid('note'),
              pitch: n.pitch,
              start: n.start,
              length: Math.max(0.05, n.length),
              velocity: Math.max(1, Math.min(127, Math.round(n.velocity)))
            }));
            const track = makeTrack(
              'instrument',
              {
                name: mt.name || midi.name,
                instrument: 'piano',
                clips: [makeMidiClip(mt.name || midi.name, startBase, length, notes)]
              },
              p.tracks.length
            );
            p.tracks.push(track);
            importedTracks++;
          }
        });
        get().toast(
          `已导入 MIDI「${midi.name}」${perFile.length} 个轨道${midi.bpm ? `（原速 ${midi.bpm} BPM）` : ''}`,
          'success'
        );
      } catch (err) {
        get().toast(`无法导入 ${file.name}：${(err as Error).message}`, 'error');
      }
    }
    if (importedTracks > 0) {
      set((s) => ({ ui: { ...s.ui, view: 'arrange' } }));
    }
  },

  startRecording: async () => {
    if (recorder.active || isMidiTaking()) return;
    const state = get();
    const armedMidi = state.project.tracks.find((t) => t.armed && t.type !== 'audio');
    if (armedMidi) {
      try {
        await engine.ensure(state.project);
        beginMidiTake(armedMidi.id, engine.position());
        engine.setRecording(true);
        get().setUI({ recordingActive: true });
        if (!engine.playing) await engine.play(engine.position());
        get().toast(`MIDI 录音中 → ${armedMidi.name}：演奏 MIDI 键盘或虚拟键盘`);
      } catch (err) {
        engine.setRecording(false);
        get().setUI({ recordingActive: false });
        get().toast((err as Error).message, 'error');
      }
      return;
    }
    let track = state.project.tracks.find((t) => t.type === 'audio' && t.armed);
    if (!track) {
      const id = get().addTrack('audio', { name: '录音轨' });
      get().updateProject((p) => {
        const t = p.tracks.find((x) => x.id === id);
        if (t) t.armed = true;
        for (const other of p.tracks) if (other.type === 'audio' && other.id !== id) other.armed = false;
      });
      track = get().project.tracks.find((t) => t.id === id);
    }
    if (!track) {
      get().toast('请先创建音频轨', 'error');
      return;
    }
    try {
      await engine.ensure(get().project);
      await recorder.start(get().ui.monitorInput);
      recordingTrackId = track.id;
      recordStartBeat = engine.position();
      engine.setRecording(true);
      get().setUI({ recordingActive: true });
      if (!engine.playing) await engine.play(recordStartBeat);
      get().toast('录音中…再次点击录音按钮结束');
    } catch (err) {
      engine.setRecording(false);
      get().setUI({ recordingActive: false });
      get().toast((err as Error).message, 'error');
    }
  },

  stopRecording: async () => {
    if (isMidiTaking()) {
      const take = endMidiTake(engine.position());
      engine.setRecording(false);
      get().setUI({ recordingActive: false });
      if (!take) {
        get().toast('本次 MIDI 录音没有捕捉到音符', 'error');
        return;
      }
      const maxEnd = take.notes.reduce((m, n) => Math.max(m, n.start + n.length), 0);
      const p0 = get().project;
      const barLen = (p0.timeSigNum * 4) / Math.max(1, p0.timeSigDen);
      const clip = makeMidiClip(
        'MIDI 录音',
        take.originBeat,
        Math.max(barLen, Math.ceil(maxEnd / barLen) * barLen),
        take.notes
      );
      get().updateProject((p) => {
        const tr = p.tracks.find((t) => t.id === take.trackId);
        if (tr) tr.clips.push(clip);
      });
      get().setUI({ selectedClipIds: [clip.id], selectedTrackId: take.trackId });
      get().toast(`已录制 ${take.notes.length} 个音符`, 'success');
      return;
    }
    if (!recorder.active) {
      get().setUI({ recordingActive: false });
      return;
    }
    const trackId = recordingTrackId;
    try {
      const { blob } = await recorder.stop();
      engine.setRecording(false);
      get().setUI({ recordingActive: false });
      const raw = await blob.arrayBuffer();
      const buffer = await decodeAudioData(raw);
      const id = uid('asset');
      registerBuffer(id, buffer, raw);
      const meta: AssetMeta = {
        id,
        name: `录音 ${new Date().toLocaleTimeString('zh-CN')}`,
        kind: 'audio',
        duration: buffer.duration,
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
        size: blob.size,
        mime: blob.type || 'audio/webm',
        addedAt: Date.now()
      };
      set((s) => ({ assets: [...s.assets, meta] }));
      const bpm = get().project.bpm;
      const lengthBeats = Math.max(0.25, (buffer.duration * bpm) / 60);
      let targetTrack = trackId;
      if (!get().project.tracks.some((t) => t.id === targetTrack)) {
        targetTrack = get().addTrack('audio', { name: '录音轨' });
      }
      const clip = makeAudioClip(meta.name, id, recordStartBeat, lengthBeats);
      get().addClip(targetTrack!, clip);
      get().toast('录音已保存为音频片段', 'success');
    } catch (err) {
      engine.setRecording(false);
      get().setUI({ recordingActive: false });
      get().toast((err as Error).message, 'error');
    } finally {
      recordingTrackId = null;
    }
  },

  cancelRecording: () => {
    recorder.cancel();
    cancelMidiTake();
    engine.setRecording(false);
    recordingTrackId = null;
    get().setUI({ recordingActive: false });
    get().toast('已取消录音');
  },

  newProject: (withDemo, demoId) => {
    const p = withDemo
      ? createDemoProject(demoId)
      : createEmptyProject(`Untitled ${new Date().toLocaleDateString('zh-CN')}`);
    engine.stop();
    recorder.cancel();
    cancelMidiTake();
    engine.setRecording(false);
    set({
      project: p,
      past: [],
      future: [],
      gestureBase: null,
      dirty: withDemo,
      ready: true,
      assets: withDemo ? [] : get().assets,
      ui: {
        ...get().ui,
        recordingActive: false,
        demoDialogOpen: false,
        openDialogOpen: false,
        exportDialogOpen: false,
        midiDialogOpen: false,
        view: 'arrange',
        selectedTrackId: p.tracks[0]?.id ?? null,
        selectedClipIds: [],
        selectedNoteIds: [],
        editingClipId: null,
        effectsTrackId: null,
        welcome: false
      }
    });
    engine.setProject(p);
  },

  loadDemo: (demoId) => {
    get().newProject(true, demoId);
    const p = get().project;
    get().toast(`已加载示例「${p.name}」· ${p.bpm} BPM · ${p.tracks.length} 轨，点击播放试听`, 'success');
  },

  initApp: async () => {
    if (get().ready) return;
    try {
      const lastId = await getMeta<string>('lastProjectId');
      if (lastId) {
        const rec = await loadProjectRecord(lastId);
        if (rec) {
          await applyProjectRecord(rec.data, set, get);
          set({ ready: true, dirty: false });
          return;
        }
      }
      set({ ready: true });
    } catch (err) {
      console.warn('恢复工程失败', err);
      set({ ready: true });
      get().toast(`无法恢复上次工程：${(err as Error).message}`, 'error');
    }
  },

  saveProject: async (auto = false) => {
    const state = get();
    if (state.saving) return;
    set({ saving: true });
    try {
      const project = { ...state.project, updatedAt: Date.now() };
      for (const id of collectAssetIds(project)) {
        const raw = getRaw(id);
        if (!raw) continue;
        if (!(await hasAssetRecord(id))) {
          const meta = state.assets.find((a) => a.id === id);
          await saveAssetRecord({
            id,
            name: meta?.name ?? id,
            mime: meta?.mime ?? 'audio/wav',
            data: raw,
            addedAt: Date.now()
          });
        }
      }
      await saveProjectRecord(project);
      await setMeta('lastProjectId', project.id);
      set({ saving: false, dirty: false, lastSavedAt: Date.now() });
      if (!auto) get().toast('工程已保存到本地', 'success');
    } catch (err) {
      set({ saving: false });
      get().toast(`保存失败：${(err as Error).message}`, 'error');
    }
  },

  saveProjectAs: async () => {
    const p = get().project;
    const copy = {
      ...p,
      id: uid('proj'),
      name: `${p.name} 副本`,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    engine.stop();
    set({ project: copy, dirty: true, past: [], future: [] });
    engine.setProject(copy);
    await get().saveProject(false);
  },

  loadProjectById: async (id) => {
    try {
      const rec = await loadProjectRecord(id);
      if (!rec) {
        get().toast('找不到该工程，可能已被删除', 'error');
        return;
      }
      await applyProjectRecord(rec.data, set, get);
      await setMeta('lastProjectId', id);
      set({ ready: true, dirty: false });
      engine.stop();
      get().toast(`已打开「${rec.name}」`, 'success');
    } catch (err) {
      get().toast(`打开工程失败：${(err as Error).message}`, 'error');
    }
  },

  refreshSaveList: async () => {
    try {
      const list = await listProjectRecords();
      return list.map((r) => ({ id: r.id, name: r.name, updatedAt: r.updatedAt }));
    } catch (err) {
      get().toast(`读取本地工程列表失败：${(err as Error).message}`, 'error');
      return [];
    }
  },

  deleteSave: async (id) => {
    try {
      await deleteProjectRecord(id);
      get().toast('工程已删除');
    } catch (err) {
      get().toast(`删除失败：${(err as Error).message}`, 'error');
    }
  },

  exportProjectFile: (includeAssets) => {
    const state = get();
    const assets = [];
    if (includeAssets) {
      for (const id of collectAssetIds(state.project)) {
        const raw = getRaw(id);
        const meta = state.assets.find((a) => a.id === id);
        if (!raw) {
          get().toast('部分音频资源缺少原始数据，工程文件将不包含该资源', 'error');
          continue;
        }
        assets.push({
          id,
          name: meta?.name ?? id,
          mime: meta?.mime ?? 'audio/wav',
          data: arrayBufferToBase64(raw)
        });
      }
    }
    const blob = projectToFile(state.project, assets);
    downloadBlob(blob, `${sanitizeFileName(state.project.name)}.wdaw.json`);
    get().toast('工程文件已导出', 'success');
  },

  importProjectFile: async (file) => {
    try {
      const parsed = await parseProjectFile(file);
      for (const a of parsed.assets) {
        try {
          const buffer = await decodeAudioData(a.raw);
          registerBuffer(a.id, buffer, a.raw);
          if (!(await hasAssetRecord(a.id))) {
            await saveAssetRecord({
              id: a.id,
              name: a.name,
              mime: a.mime,
              data: a.raw,
              addedAt: Date.now()
            });
          }
        } catch (err) {
          console.warn('工程内音频资源解码失败', a.name, err);
        }
      }
      const metas: AssetMeta[] = parsed.assets
        .filter((a) => hasBuffer(a.id))
        .map((a) => {
          const buf = getBuffer(a.id)!;
          return {
            id: a.id,
            name: a.name,
            kind: 'audio' as const,
            duration: buf.duration,
            sampleRate: buf.sampleRate,
            channels: buf.numberOfChannels,
            size: a.raw.byteLength,
            mime: a.mime,
            addedAt: Date.now()
          };
        });
      engine.stop();
      set((s) => ({
        project: parsed.project,
        assets: metas,
        past: [],
        future: [],
        gestureBase: null,
        dirty: true,
        ready: true,
        ui: {
          ...s.ui,
          view: 'arrange',
          selectedTrackId: parsed.project.tracks[0]?.id ?? null,
          selectedClipIds: [],
          selectedNoteIds: [],
          editingClipId: null,
          welcome: false
        }
      }));
      engine.setProject(parsed.project);
      get().toast(`已导入工程「${parsed.project.name}」`, 'success');
    } catch (err) {
      get().toast(`导入工程失败：${(err as Error).message}`, 'error');
    }
  },

  exportAudio: async (req) => {
    const state = get();
    if (state.exportState.active) return;
    const mp3 = req.format === 'mp3';
    const project = state.project;
    let startBeat = 0;
    let endBeat = projectEndBeat(project);
    if (req.range === 'loop') {
      if (!project.loop.enabled) {
        get().setExportState({ error: '循环区间未启用，请先开启循环' });
        return;
      }
      startBeat = project.loop.start;
      endBeat = project.loop.end;
    } else if (req.range === 'custom') {
      startBeat = Math.max(0, req.startBeat ?? 0);
      endBeat = Math.max(startBeat + 1, req.endBeat ?? endBeat);
    }
    if (endBeat - startBeat < 0.25) {
      get().setExportState({ error: '导出时长过短' });
      return;
    }
    get().setExportState({ active: true, progress: 0, message: '准备导出…', error: null });
    try {
      const result = await renderProject(project, {
        startBeat,
        endBeat,
        sampleRate: req.sampleRate,
        tailSeconds: 1.5,
        onProgress: (progress, message) => get().setExportState({ progress: progress * (mp3 ? 0.55 : 0.95), message })
      });
      get().setExportState({ message: mp3 ? '正在编码 MP3…' : '正在编码 WAV…' });
      const audio = mp3
        ? await encodeMp3(result.buffer, req.bitrate, p => get().setExportState({ progress: 0.55 + p * 0.45 }))
        : encodeWav([result.buffer.getChannelData(0), result.buffer.getChannelData(1)], req.sampleRate, req.bitDepth);
      const suffix = mp3 ? req.bitrate + 'kbps.mp3' : req.bitDepth + 'bit.wav';
      const fileName = `${sanitizeFileName(project.name)}_${req.sampleRate / 1000}k_${suffix}`;
      downloadBlob(audio, fileName);
      get().setExportState({ active: false, progress: 1, message: '导出完成', error: null });
      if (result.peak < 0.0005) {
        get().toast('导出文件几乎为静音，请检查轨道是否被静音或片段是否在导出范围内', 'error');
      } else {
        get().toast(`已导出 ${fileName}（峰值 ${(20 * Math.log10(result.peak || 1)).toFixed(1)} dBFS）`, 'success');
      }
    } catch (err) {
      get().setExportState({
        active: false,
        progress: 0,
        message: '',
        error: (err as Error).message
      });
      get().toast(`导出失败：${(err as Error).message}`, 'error');
    }
  },

  setExportState: (patch) => set((s) => ({ exportState: { ...s.exportState, ...patch } })),

  toggleMetronome: () => {
    const next = !get().ui.metronome;
    get().setUI({ metronome: next });
    engine.setMetronome(next, get().ui.metronomeVolume);
  }
}));

function defaultTrackName(tracks: Track[], type: TrackType): string {
  const count = tracks.filter((t) => t.type === type).length + 1;
  return type === 'audio' ? `音频轨 ${count}` : type === 'drum' ? `鼓组 ${count}` : `乐器轨 ${count}`;
}

async function applyProjectRecord(
  raw: unknown,
  set: (partial: Partial<DAWState>) => void,
  get: () => DAWState
) {
  const project = sanitizeProject(raw);
  const metas: AssetMeta[] = [];
  for (const id of collectAssetIds(project)) {
    if (!hasBuffer(id)) {
      try {
        const rec = await loadAssetRecord(id);
        if (rec) {
          const buffer = await decodeAudioData(rec.data);
          registerBuffer(id, buffer, rec.data);
        }
      } catch (err) {
        console.warn('音频资源载入失败', id, err);
      }
    }
    const buf = getBuffer(id);
    if (buf) {
      const meta = get().assets.find((a) => a.id === id);
      metas.push({
        id,
        name: meta?.name ?? id,
        kind: 'audio',
        duration: buf.duration,
        sampleRate: buf.sampleRate,
        channels: buf.numberOfChannels,
        size: buf.length * buf.numberOfChannels * 4,
        mime: meta?.mime,
        addedAt: Date.now()
      });
    }
  }
  const missing = collectAssetIds(project).filter((id) => !hasBuffer(id));
  set({
    project,
    assets: metas,
    past: [],
    future: [],
    gestureBase: null,
    dirty: false,
    ui: {
      ...get().ui,
      view: 'arrange',
      selectedTrackId: project.tracks[0]?.id ?? null,
      selectedClipIds: [],
      selectedNoteIds: [],
      editingClipId: null,
      effectsTrackId: null,
      welcome: false
    }
  });
  engine.setProject(project);
  if (missing.length > 0) {
    get().toast(`有 ${missing.length} 个音频资源缺失，相关片段将无声`, 'error');
  }
}

/** Save helper used by autosave timers. */
export async function persistProjectSilently(): Promise<void> {
  const state = useDAW.getState();
  if (!state.dirty || state.saving) return;
  await state.saveProject(true);
}

export function currentBeatFromEngine(): number {
  return engine.position();
}

