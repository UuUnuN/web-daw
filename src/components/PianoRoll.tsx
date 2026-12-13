import { useTheme } from '../state/theme';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDAW } from '../state/store';
import { engine } from '../audio/engine';
import { DRUM_LANES, INSTRUMENTS, instrumentDefaultParams } from '../audio/instruments';
import type { MidiClip, Note, Track } from '../types';
import { clamp } from '../utils/misc';
import { barLengthBeats, isBlackKey, noteName, scalePitchClasses, snapBeats, SCALES } from '../utils/music';
import { useComputerKeyboard } from '../hooks/useVirtualKeyboard';
import { makeMidiClip } from '../state/factory';
import { writeMidi } from '../midi/midiFile';
import { downloadBlob } from '../utils/wav';
import { NoteTools } from './NoteTools';
import {
  CopyIcon,
  DownloadIcon,
  MusicIcon,
  PlusIcon,
  TrashIcon,
  UploadIcon,
  ZoomIn,
  ZoomOut
} from './icons';

const KEY_W = 62;

interface NoteSnapshot {
  id: string;
  pitch: number;
  start: number;
  length: number;
  velocity: number;
}

export function PianoRoll() {
  const palette = useTheme(s => s.canvas);
  const project = useDAW((s) => s.project);
  const ui = useDAW((s) => s.ui);
  const setUI = useDAW((s) => s.setUI);
  const updateProject = useDAW((s) => s.updateProject);
  const beginGesture = useDAW((s) => s.beginGesture);
  const endGesture = useDAW((s) => s.endGesture);
  const openMenu = useDAW((s) => s.openMenu);
  const copyNotes = useDAW((s) => s.copyNotes);
  const pasteNotes = useDAW((s) => s.pasteNotes);
  const toast = useDAW((s) => s.toast);
  const importMidiFiles = useDAW((s) => s.importMidiFiles);

  const [ppx, setPpx] = useState(56);
  const [octave, setOctave] = useState(4);
  const [showScale, setShowScale] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLCanvasElement>(null);
  const keysRef = useRef<HTMLCanvasElement>(null);
  const rulerRef = useRef<HTMLCanvasElement>(null);
  const velRef = useRef<HTMLCanvasElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const marqueeRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const [marquee, setMarquee] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const midiInput = useRef<HTMLInputElement>(null);

  const clipInfo = useMemo(() => {
    for (const t of project.tracks) {
      const c = t.clips.find((x) => x.id === ui.editingClipId);
      if (c && c.kind === 'midi') return { track: t, clip: c };
    }
    for (const t of project.tracks) {
      const c = t.clips.find((x) => x.kind === 'midi') as MidiClip | undefined;
      if (c) return { track: t, clip: c };
    }
    return null;
  }, [project, ui.editingClipId]);

  const clip = clipInfo?.clip ?? null;
  const track = clipInfo?.track ?? null;
  const isDrum = track?.type === 'drum';
  const rowH = isDrum ? 24 : 14;
  const topPitch = isDrum ? 55 : 127;
  const pitchCount = isDrum ? 24 : 128;
  const gridHeight = pitchCount * rowH;

  const barLen = barLengthBeats(project.timeSigNum, project.timeSigDen);
  const contentBeats = useMemo(() => {
    if (!clip) return 8;
    let maxEnd = clip.length;
    for (const n of clip.notes) maxEnd = Math.max(maxEnd, n.start + n.length);
    return Math.max(clip.length, maxEnd, barLen);
  }, [clip, barLen]);
  const contentWidth = Math.max(200, contentBeats * ppx);

  const selected = useMemo(() => new Set(ui.selectedNoteIds), [ui.selectedNoteIds]);
  const pressed = useComputerKeyboard(track?.id ?? null, octave);

  useEffect(() => {
    if (clip && ui.editingClipId !== clip.id) {
      setUI({ editingClipId: clip.id, selectedTrackId: track?.id });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip?.id]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (scroller) scroller.scrollTop = Math.max(0, (topPitch - 72) * rowH - 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip?.id, isDrum]);

  const clipOffset = clip?.offset ?? 0;
  const absOffset = clip ? clip.start - clip.offset : 0;

  const pitchAt = (y: number) => clamp(topPitch - Math.floor(y / rowH), 0, 127);

  const noteAt = useCallback(
    (x: number, y: number): { note: Note; edge: boolean } | null => {
      if (!clip) return null;
      const pitch = pitchAt(y);
      for (let i = clip.notes.length - 1; i >= 0; i--) {
        const n = clip.notes[i];
        if (n.pitch !== pitch) continue;
        const nx = (n.start - clip.offset) * ppx;
        const nw = Math.max(3, n.length * ppx);
        if (x >= nx - 2 && x <= nx + nw + 2) {
          return { note: n, edge: x > nx + nw - 7 };
        }
      }
      return null;
    },
    [clip, ppx, rowH, topPitch]
  );

  /* ------------------------------ draw grid ------------------------------ */
  useEffect(() => {
    const canvas = gridRef.current;
    if (!canvas || !clip) return;
    const rawW = contentWidth;
    const scale = Math.min(1, 6000 / rawW);
    const dpr = Math.min(2, window.devicePixelRatio || 1) * scale;
    canvas.width = Math.max(1, Math.round(rawW * dpr));
    canvas.height = Math.round(gridHeight * dpr);
    canvas.style.width = `${rawW}px`;
    canvas.style.height = `${gridHeight}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rawW, gridHeight);

    const scaleSet = scalePitchClasses(ui.scaleRoot, ui.scaleName);
    const barLenLocal = barLengthBeats(project.timeSigNum, project.timeSigDen);

    for (let i = 0; i < pitchCount; i++) {
      const pitch = topPitch - i;
      const y = i * rowH;
      const black = isBlackKey(pitch);
      let color = black ? palette.black : palette.row;
      if (showScale) {
        if (scaleSet.has(((pitch % 12) + 12) % 12)) color = black ? palette.scaleBlack : palette.scale;
        if (((pitch - ui.scaleRoot) % 12 + 12) % 12 === 0) color = black ? palette.rootBlack : palette.root;
      }
      ctx.fillStyle = color;
      ctx.fillRect(0, y, rawW, rowH);
      ctx.fillStyle = pitch % 12 === 0 ? palette.grid(0.10) : palette.grid(0.035);
      ctx.fillRect(0, y + rowH - 1, rawW, 1);
    }

    // horizontal loop region shading
    if (project.loop.enabled) {
      const loopStartX = (project.loop.start - absOffset) * ppx;
      const loopEndX = (project.loop.end - absOffset) * ppx;
      if (loopEndX > 0 && loopStartX < rawW) {
        ctx.fillStyle = 'rgba(77,163,255,0.05)';
        ctx.fillRect(Math.max(0, loopStartX), 0, Math.min(rawW, loopEndX) - Math.max(0, loopStartX), gridHeight);
      }
    }

    // vertical grid
    const firstBeat = Math.ceil(absOffset);
    const lastBeat = Math.floor(absOffset + contentBeats);
    for (let b = firstBeat; b <= lastBeat; b++) {
      const x = Math.round((b - absOffset) * ppx) + 0.5;
      const isBar = ((b % barLenLocal) + barLenLocal) % barLenLocal < 1e-6;
      ctx.fillStyle = isBar ? palette.grid(0.18) : palette.grid(0.06);
      ctx.fillRect(x, 0, 1, gridHeight);
      if (isBar) {
        ctx.fillStyle = palette.grid(0.02);
        ctx.fillRect(x, 0, ppx * barLenLocal, gridHeight);
      }
    }
    if (ppx * (ui.snap || 0.25) > 9 && (ui.snap || 0.25) < 1) {
      const step = ui.snap || 0.25;
      for (let b = Math.ceil(absOffset / step) * step; b <= absOffset + contentBeats; b += step) {
        if (Math.abs(b - Math.round(b)) < 1e-6) continue;
        const x = Math.round((b - absOffset) * ppx) + 0.5;
        ctx.fillStyle = palette.grid(0.028);
        ctx.fillRect(x, 0, 1, gridHeight);
      }
    }

    // notes
    for (const n of clip.notes) {
      const x = (n.start - clip.offset) * ppx;
      const w = Math.max(3, n.length * ppx);
      if (x > rawW || x + w < 0) continue;
      const y = (topPitch - n.pitch) * rowH;
      const sel = selected.has(n.id);
      const alpha = 0.5 + (n.velocity / 127) * 0.5;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = sel ? palette.selected : track?.color ?? '#4da3ff';
      const h = rowH - 2;
      ctx.fillRect(x + 0.5, y + 1, w, h);
      ctx.globalAlpha = 1;
      if (sel) {
        ctx.strokeStyle = '#0b1016';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      // velocity strip inside note
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(x + 2, y + h - 2, Math.max(1, (w - 4) * (n.velocity / 127)), 1.5);
    }

    // playhead handled by DOM overlay
  }, [
    palette,
    clip,
    ppx,
    contentWidth,
    gridHeight,
    rowH,
    topPitch,
    pitchCount,
    selected,
    showScale,
    ui.scaleRoot,
    ui.scaleName,
    ui.snap,
    project.timeSigNum,
    project.timeSigDen,
    project.loop,
    absOffset,
    contentBeats,
    track?.color,
    isDrum
  ]);

  /* ------------------------------ draw keys ------------------------------ */
  useEffect(() => {
    const canvas = keysRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = KEY_W * dpr;
    canvas.height = gridHeight * dpr;
    canvas.style.width = `${KEY_W}px`;
    canvas.style.height = `${gridHeight}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, KEY_W, gridHeight);
    for (let i = 0; i < pitchCount; i++) {
      const pitch = topPitch - i;
      const y = i * rowH;
      const black = isBlackKey(pitch);
      ctx.fillStyle = black ? '#141a22' : '#d9e2ec';
      ctx.fillRect(0, y, KEY_W, rowH);
      if (black) {
        ctx.fillStyle = '#0a0e13';
        ctx.fillRect(0, y, KEY_W * 0.62, rowH);
      }
      ctx.fillStyle = black ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.12)';
      ctx.fillRect(0, y + rowH - 1, KEY_W, 1);
      if (pressed.includes(pitch)) {
        ctx.fillStyle = 'rgba(77,163,255,0.55)';
        ctx.fillRect(0, y, KEY_W, rowH);
      }
      if (isDrum || pitch % 12 === 0) {
        ctx.fillStyle = black ? '#8fa0b3' : '#3a4757';
        ctx.font = `${isDrum ? 9 : 8.5}px ui-monospace, monospace`;
        ctx.textAlign = 'right';
        const lane = DRUM_LANES.find((l) => l.pitch === pitch);
        const label = isDrum ? lane?.label ?? noteName(pitch) : noteName(pitch);
        ctx.fillText(label, KEY_W - 4, y + rowH / 2 + 3);
        ctx.textAlign = 'left';
      }
    }
  }, [clip?.id, gridHeight, rowH, topPitch, pitchCount, isDrum, pressed]);

  /* ------------------------------ draw ruler ----------------------------- */
  useEffect(() => {
    const canvas = rulerRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = contentWidth * dpr;
    canvas.height = 24 * dpr;
    canvas.style.width = `${contentWidth}px`;
    canvas.style.height = '24px';
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, contentWidth, 24);
    ctx.fillStyle = palette.ruler;
    ctx.fillRect(0, 0, contentWidth, 24);
    ctx.font = '9px ui-monospace, monospace';
    const barLenLocal = barLengthBeats(project.timeSigNum, project.timeSigDen);
    const first = Math.ceil(absOffset / barLenLocal) * barLenLocal;
    for (let b = first; b <= absOffset + contentBeats; b += barLenLocal) {
      const x = (b - absOffset) * ppx;
      if (x < -50) continue;
      ctx.fillStyle = palette.grid(0.22);
      ctx.fillRect(Math.round(x) + 0.5, 14, 1, 10);
      ctx.fillStyle = palette.label;
      ctx.fillText(String(Math.round(b / barLenLocal + 1e-6) + 1), x + 4, 11);
    }
    for (let b = Math.ceil(absOffset); b <= absOffset + contentBeats; b++) {
      if (Math.abs(b % barLenLocal) < 1e-6) continue;
      const x = (b - absOffset) * ppx;
      ctx.fillStyle = palette.grid(0.1);
      ctx.fillRect(Math.round(x) + 0.5, 18, 1, 6);
    }
    ctx.fillStyle = palette.line;
    ctx.fillRect(0, 23, contentWidth, 1);
  }, [palette, contentWidth, ppx, absOffset, contentBeats, project.timeSigNum, project.timeSigDen]);

  /* --------------------------- draw velocity lane ------------------------ */
  useEffect(() => {
    const canvas = velRef.current;
    if (!canvas || !clip) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = contentWidth * dpr;
    canvas.height = 84 * dpr;
    canvas.style.width = `${contentWidth}px`;
    canvas.style.height = '84px';
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, contentWidth, 84);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, contentWidth, 84);
    ctx.fillStyle = palette.grid(0.05);
    ctx.font = '8px ui-monospace, monospace';
    for (const v of [32, 64, 96, 127]) {
      const y = 84 - (v / 127) * 78 - 2;
      ctx.fillRect(0, y, contentWidth, 1);
    }
    for (const n of clip.notes) {
      const x = (n.start - clip.offset) * ppx;
      if (x < -6 || x > contentWidth + 6) continue;
      const h = (n.velocity / 127) * 74;
      const sel = selected.has(n.id);
      ctx.fillStyle = sel ? palette.selected : 'rgba(77,163,255,0.55)';
      ctx.fillRect(x, 84 - h - 2, 4, h);
    }
  }, [palette, clip, ppx, contentWidth, selected]);

  /* ------------------------------- playhead ------------------------------ */
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const el = playheadRef.current;
      if (el && clip) {
        const beat = engine.position();
        const x = (beat - clip.start + clip.offset) * ppx;
        if (x >= -2 && x <= contentWidth + 2) {
          el.style.display = 'block';
          el.style.transform = `translateX(${x}px)`;
        } else {
          el.style.display = 'none';
        }
        const scroller = scrollRef.current;
        if (scroller && engine.playing && useDAW.getState().ui.followPlayhead) {
          const viewX = x + KEY_W;
          const left = scroller.scrollLeft;
          const right = left + scroller.clientWidth;
          if (viewX > right - 80) scroller.scrollLeft = viewX - scroller.clientWidth + 160;
          else if (viewX < left + KEY_W + 20) scroller.scrollLeft = Math.max(0, viewX - KEY_W - 40);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [clip, ppx, contentWidth]);

  /* -------------------------------- wheel -------------------------------- */
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const handler = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const rect = scroller.getBoundingClientRect();
      const localX = e.clientX - rect.left + scroller.scrollLeft - KEY_W;
      const beat = localX / ppx;
      const next = clamp(ppx * (e.deltaY < 0 ? 1.12 : 0.89), 12, 240);
      setPpx(next);
      requestAnimationFrame(() => {
        scroller.scrollLeft = Math.max(0, beat * next + KEY_W - (e.clientX - rect.left));
      });
    };
    scroller.addEventListener('wheel', handler, { passive: false });
    return () => scroller.removeEventListener('wheel', handler);
  }, [ppx]);

  const previewNote = (pitch: number, velocity: number) => {
    if (!track) return;
    engine.previewNote(track.id, pitch, velocity, 0.5);
  };

  const startMarquee = (e: React.PointerEvent) => {
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    const move = (ev: PointerEvent) => {
      if (!dragging && (Math.abs(ev.clientX - startX) > 3 || Math.abs(ev.clientY - startY) > 3)) {
        dragging = true;
      }
      if (dragging) {
        setMarquee({
          left: Math.min(startX, ev.clientX),
          top: Math.min(startY, ev.clientY),
          width: Math.abs(ev.clientX - startX),
          height: Math.abs(ev.clientY - startY)
        });
      }
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setMarquee(null);
      if (!dragging || !clip) return;
      const canvas = gridRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const x1 = Math.min(startX, ev.clientX) - rect.left;
      const x2 = Math.max(startX, ev.clientX) - rect.left;
      const y1 = Math.min(startY, ev.clientY) - rect.top;
      const y2 = Math.max(startY, ev.clientY) - rect.top;
      const ids = clip.notes
        .filter((n) => {
          const nx = (n.start - clip.offset) * ppx;
          const nw = Math.max(3, n.length * ppx);
          const ny = (topPitch - n.pitch) * rowH;
          return nx + nw > x1 && nx < x2 && ny + rowH > y1 && ny < y2;
        })
        .map((n) => n.id);
      setUI({ selectedNoteIds: ids });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onGridPointerDown = (e: React.PointerEvent) => {
    if (!clip || !track || e.button !== 0) return;
    const canvas = gridRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = noteAt(x, y);

    if (e.shiftKey && !hit) {
      startMarquee(e);
      return;
    }

    if (hit) {
      const { note, edge } = hit;
      const additive = e.ctrlKey || e.metaKey;
      const state = useDAW.getState();
      let ids = state.ui.selectedNoteIds;
      if (additive) {
        ids = ids.includes(note.id) ? ids.filter((id) => id !== note.id) : [...ids, note.id];
      } else if (!ids.includes(note.id)) {
        ids = [note.id];
      }
      setUI({ selectedNoteIds: ids });
      previewNote(note.pitch, note.velocity);
      const notesSnapshot: NoteSnapshot[] = clip.notes
        .filter((n) => ids.includes(n.id))
        .map((n) => ({ ...n }));
      if (notesSnapshot.length === 0) return;
      const anchor = notesSnapshot.find((n) => n.id === note.id) ?? notesSnapshot[0];
      const mode = edge ? 'resize' : 'move';
      const startX = e.clientX;
      const startY = e.clientY;
      const grid = state.ui.snap;
      beginGesture();
      const move = (ev: PointerEvent) => {
        const dx = (ev.clientX - startX) / ppx;
        const dyPitch = -Math.round((ev.clientY - startY) / rowH);
        const upd = useDAW.getState().updateProject;
        if (mode === 'move') {
          const newStart = Math.max(0, snapBeats(anchor.start + dx, grid));
          const delta = newStart - anchor.start;
          let minStart = Infinity;
          for (const n of notesSnapshot) minStart = Math.min(minStart, n.start);
          const safeDelta = Math.max(delta, -minStart);
          const minPitch = Math.min(...notesSnapshot.map((n) => n.pitch));
          const maxPitch = Math.max(...notesSnapshot.map((n) => n.pitch));
          const safePitch = clamp(dyPitch, -minPitch, 127 - maxPitch);
          upd((p) => {
            for (const t of p.tracks) {
              const c = t.clips.find((x) => x.id === clip.id);
              if (!c || c.kind !== 'midi') continue;
              for (const snap of notesSnapshot) {
                const n = c.notes.find((x) => x.id === snap.id);
                if (!n) continue;
                n.start = Math.max(0, snap.start + safeDelta);
                n.pitch = clamp(snap.pitch + safePitch, 0, 127);
              }
            }
          }, { history: false });
        } else {
          const end = Math.max(
            anchor.start + 0.0625,
            snapBeats(anchor.start + anchor.length + dx, grid)
          );
          upd((p) => {
            for (const t of p.tracks) {
              const c = t.clips.find((x) => x.id === clip.id);
              if (!c || c.kind !== 'midi') continue;
              const n = c.notes.find((x) => x.id === anchor.id);
              if (n) n.length = end - n.start;
            }
          }, { history: false });
        }
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        endGesture();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      return;
    }

    // create a note
    const beatRaw = x / ppx + clip.offset;
    const start = Math.max(0, snapBeats(beatRaw, useDAW.getState().ui.snap));
    const pitch = pitchAt(y);
    const note: Note = {
      id: `n_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      pitch,
      start,
      length: Math.max(0.0625, useDAW.getState().ui.noteLength),
      velocity: useDAW.getState().ui.velocityDefault
    };
    updateProject((p) => {
      for (const t of p.tracks) {
        const c = t.clips.find((x) => x.id === clip.id);
        if (c && c.kind === 'midi') c.notes.push(note);
      }
    });
    setUI({ selectedNoteIds: [note.id] });
    previewNote(pitch, note.velocity);
  };

  const onVelocityPointerDown = (e: React.PointerEvent) => {
    if (!clip) return;
    const canvas = velRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    let best: Note | null = null;
    let bestDist = 10;
    for (const n of clip.notes) {
      const nx = (n.start - clip.offset) * ppx;
      const dist = Math.abs(nx + 2 - x);
      if (dist < bestDist) {
        bestDist = dist;
        best = n;
      }
    }
    if (!best) return;
    const target: Note = best;
    const state = useDAW.getState();
    let ids = state.ui.selectedNoteIds;
    if (!ids.includes(target.id)) {
      ids = [target.id];
      setUI({ selectedNoteIds: ids });
    }
    const snapshot = clip.notes.filter((n) => ids.includes(n.id)).map((n) => ({ id: n.id, velocity: n.velocity }));
    if (snapshot.length === 0) return;
    const startY = e.clientY;
    beginGesture();
    const move = (ev: PointerEvent) => {
      const delta = (startY - ev.clientY) * 1.6;
      state.updateProject((p) => {
        for (const t of p.tracks) {
          const c = t.clips.find((x) => x.id === clip.id);
          if (!c || c.kind !== 'midi') continue;
          for (const s of snapshot) {
            const n = c.notes.find((x) => x.id === s.id);
            if (n) n.velocity = Math.round(clamp(s.velocity + delta, 1, 127));
          }
        }
      }, { history: false });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      endGesture();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const quantize = () => {
    if (!clip) return;
    const grid = ui.snap || 0.25;
    const ids = ui.selectedNoteIds.length ? ui.selectedNoteIds : clip.notes.map((n) => n.id);
    updateProject((p) => {
      for (const t of p.tracks) {
        const c = t.clips.find((x) => x.id === clip.id);
        if (!c || c.kind !== 'midi') continue;
        for (const n of c.notes) {
          if (!ids.includes(n.id)) continue;
          n.start = Math.max(0, snapBeats(n.start, grid));
          n.length = Math.max(grid, snapBeats(n.length, grid));
        }
      }
    });
    setUI({ selectedNoteIds: ids });
    toast(`已量化 ${ids.length} 个音符到 ${grid} 拍网格`, 'success');
  };

  if (!clip || !track) {
    const midiClips = project.tracks.flatMap((t) =>
      t.clips.filter((c) => c.kind === 'midi').map((c) => ({ track: t, clip: c as MidiClip }))
    );
    return (
      <div className="piano-roll">
        <div className="pr-empty">
          <MusicIcon size={28} style={{ opacity: 0.5 }} />
          <div>尚未选择 MIDI 片段</div>
          <div className="hint-row">
            {midiClips.slice(0, 6).map(({ track: t, clip: c }) => (
              <button
                key={c.id}
                className="btn small"
                onClick={() =>
                  setUI({ editingClipId: c.id, selectedClipIds: [c.id], selectedTrackId: t.id })
                }
              >
                {c.name} · {t.name}
              </button>
            ))}
          </div>
          <button
            className="btn primary"
            onClick={() => {
              const target =
                project.tracks.find((t) => t.type !== 'audio' && t.id === ui.selectedTrackId) ??
                project.tracks.find((t) => t.type !== 'audio');
              if (!target) {
                toast('请先创建一个乐器轨或鼓组轨', 'error');
                return;
              }
              const newClip = makeMidiClip('MIDI 片段', engine.position(), barLen, []);
              updateProject((p) => {
                const t = p.tracks.find((x) => x.id === target.id);
                if (t) t.clips.push(newClip);
              });
              setUI({ editingClipId: newClip.id, selectedClipIds: [newClip.id], selectedTrackId: target.id });
            }}
          >
            <PlusIcon size={13} />
            创建 MIDI 片段
          </button>
        </div>
      </div>
    );
  }

  const instrumentDef = INSTRUMENTS[track.instrument] ?? INSTRUMENTS.piano;

  return (
    <div className="piano-roll">
      <div className="pr-toolbar">
        <NoteTools key={clip.id} clip={clip} selected={selected} drum={isDrum} />
        <span className="pr-clip-name" title={clip.name}>
          {track.name} / {clip.name}
        </span>
        <select
          className="select-mini"
          value={clip.id}
          onChange={(e) => {
            const id = e.target.value;
            for (const t of project.tracks) {
              if (t.clips.some((c) => c.id === id)) {
                setUI({ editingClipId: id, selectedClipIds: [id], selectedTrackId: t.id, selectedNoteIds: [] });
                break;
              }
            }
          }}
          title="切换 MIDI 片段"
        >
          {project.tracks.flatMap((t) =>
            t.clips
              .filter((c) => c.kind === 'midi')
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {t.name} — {c.name}
                </option>
              ))
          )}
        </select>
        <select
          className="select-mini"
          value={track.instrument}
          onChange={(e) => {
            const id = e.target.value;
            updateProject((p) => {
              const t = p.tracks.find((x) => x.id === track.id);
              if (t) {
                t.instrument = id;
                t.instrumentParams = instrumentDefaultParams(id);
              }
            });
            toast(`音色切换为 ${INSTRUMENTS[id]?.name ?? id}`);
          }}
          title="轨道音色"
          disabled={isDrum}
        >
          {Object.values(INSTRUMENTS)
            .filter((i) => (isDrum ? i.id === 'drums' : i.id !== 'drums'))
            .map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
        </select>
        <div className="toolbar-sep" />
        <span className="toolbar-label">吸附</span>
        <select
          className="select-mini"
          value={ui.snap}
          onChange={(e) => setUI({ snap: Number(e.target.value) })}
        >
          <option value={0}>关闭</option>
          <option value={1}>1 拍</option>
          <option value={0.5}>1/8</option>
          <option value={0.25}>1/16</option>
          <option value={0.125}>1/32</option>
        </select>
        <span className="toolbar-label">长度</span>
        <select
          className="select-mini"
          value={ui.noteLength}
          onChange={(e) => setUI({ noteLength: Number(e.target.value) })}
        >
          <option value={0.0625}>1/64</option>
          <option value={0.125}>1/32</option>
          <option value={0.25}>1/16</option>
          <option value={0.5}>1/8</option>
          <option value={1}>1/4</option>
          <option value={2}>1/2</option>
          <option value={4}>1 小节</option>
        </select>
        <div className="toolbar-sep" />
        <span className="toolbar-label">音阶</span>
        <select
          className="select-mini"
          value={ui.scaleRoot}
          onChange={(e) => setUI({ scaleRoot: Number(e.target.value) })}
          title="根音"
        >
          {['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((n, i) => (
            <option key={n} value={i}>
              {n}
            </option>
          ))}
        </select>
        <select
          className="select-mini"
          value={ui.scaleName}
          onChange={(e) => setUI({ scaleName: e.target.value })}
        >
          {Object.keys(SCALES).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <button
          className={`icon-btn ${showScale ? 'active' : ''}`}
          title="高亮音阶"
          onClick={() => setShowScale((v) => !v)}
        >
          <span style={{ fontSize: 12 }}>♯</span>
        </button>
        <div className="toolbar-sep" />
        <button className="btn small" onClick={quantize} title="将选中音符（或全部）对齐到网格">
          量化
        </button>
        <button
          className="icon-btn"
          title="复制选中音符（Ctrl+C）"
          onClick={() => copyNotes(clip.notes.filter((n) => selected.has(n.id)))}
        >
          <CopyIcon size={13} />
        </button>
        <button
          className="icon-btn"
          title="粘贴音符（Ctrl+V）"
          onClick={() => {
            const beat = Math.max(0, snapBeats(engine.position() - clip.start + clip.offset, ui.snap));
            pasteNotes(clip.id, beat);
          }}
        >
          <span style={{ fontSize: 11 }}>⎘</span>
        </button>
        <button
          className="icon-btn"
          title="删除选中音符（Delete）"
          onClick={() => {
            updateProject((p) => {
              for (const t of p.tracks) {
                const c = t.clips.find((x) => x.id === clip.id);
                if (c && c.kind === 'midi') c.notes = c.notes.filter((n) => !selected.has(n.id));
              }
            });
            setUI({ selectedNoteIds: [] });
          }}
          disabled={selected.size === 0}
        >
          <TrashIcon size={13} />
        </button>
        <div className="spacer" />
        <button
          className="icon-btn"
          title="八度降低"
          onClick={() => {
            setOctave((o) => Math.max(0, o - 1));
            scrollRef.current?.scrollBy({ top: 12 * rowH, behavior: 'smooth' });
          }}
        >
          -
        </button>
        <span className="toolbar-label mono">OCT {octave}</span>
        <button
          className="icon-btn"
          title="八度升高"
          onClick={() => {
            setOctave((o) => Math.min(8, o + 1));
            scrollRef.current?.scrollBy({ top: -12 * rowH, behavior: 'smooth' });
          }}
        >
          +
        </button>
        <button className="icon-btn" onClick={() => setPpx((p) => clamp(p * 0.85, 12, 240))} title="缩小">
          <ZoomOut size={13} />
        </button>
        <button className="icon-btn" onClick={() => setPpx((p) => clamp(p * 1.15, 12, 240))} title="放大">
          <ZoomIn size={13} />
        </button>
        <button
          className="icon-btn"
          title="导入 MIDI 文件"
          onClick={() => midiInput.current?.click()}
        >
          <UploadIcon size={13} />
        </button>
        <button
          className="icon-btn"
          title="导出工程为 MIDI 文件"
          onClick={() => {
            const blob = writeMidi(project);
            downloadBlob(blob, `${project.name || 'project'}.mid`);
            toast('已导出 MIDI 文件', 'success');
          }}
        >
          <DownloadIcon size={13} />
        </button>
      </div>

      <div className="pr-scroll" ref={scrollRef}>
        <div className="pr-body" style={{ width: KEY_W + contentWidth }}>
          <div className="pr-ruler">
            <div className="pr-ruler-keyspace" />
            <canvas ref={rulerRef} onPointerDown={(e) => {
              const canvas = rulerRef.current;
              if (!canvas) return;
              const rect = canvas.getBoundingClientRect();
              const beat = (e.clientX - rect.left) / ppx + clip.start - clip.offset;
              engine.seek(Math.max(0, snapBeats(beat, ui.snap)));
            }} />
          </div>
          <div className="pr-main" style={{ height: gridHeight }}>
            <div className="pr-keys" style={{ height: gridHeight }}>
              <canvas
                ref={keysRef}
                onPointerDown={(e) => {
                  const canvas = keysRef.current;
                  if (!canvas) return;
                  const rect = canvas.getBoundingClientRect();
                  const pitch = pitchAt(e.clientY - rect.top);
                  previewNote(pitch, 100);
                }}
              />
            </div>
            <div className="pr-grid" style={{ width: contentWidth, height: gridHeight }}>
              <canvas
                ref={gridRef}
                onPointerDown={onGridPointerDown}
                onContextMenu={(e) => {
                  e.preventDefault();
                  const canvas = gridRef.current;
                  if (!canvas) return;
                  const rect = canvas.getBoundingClientRect();
                  const x = e.clientX - rect.left;
                  const y = e.clientY - rect.top;
                  const hit = noteAt(x, y);
                  if (hit) {
                    const ids = selected.has(hit.note.id)
                      ? [...selected]
                      : [hit.note.id];
                    if (!selected.has(hit.note.id)) setUI({ selectedNoteIds: ids });
                    openMenu(e.clientX, e.clientY, [
                      {
                        label: '复制音符',
                        action: () => copyNotes(clip.notes.filter((n) => ids.includes(n.id)))
                      },
                      {
                        label: '删除音符',
                        danger: true,
                        action: () => {
                          updateProject((p) => {
                            for (const t of p.tracks) {
                              const c = t.clips.find((z) => z.id === clip.id);
                              if (c && c.kind === 'midi') c.notes = c.notes.filter((n) => !ids.includes(n.id));
                            }
                          });
                          setUI({ selectedNoteIds: [] });
                        }
                      },
                      { separator: true, label: '' },
                      {
                        label: '力度 127',
                        action: () =>
                          updateProject((p) => {
                            for (const t of p.tracks) {
                              const c = t.clips.find((z) => z.id === clip.id);
                              if (c && c.kind === 'midi')
                                for (const n of c.notes) if (ids.includes(n.id)) n.velocity = 127;
                            }
                          })
                      },
                      {
                        label: '力度 64',
                        action: () =>
                          updateProject((p) => {
                            for (const t of p.tracks) {
                              const c = t.clips.find((z) => z.id === clip.id);
                              if (c && c.kind === 'midi')
                                for (const n of c.notes) if (ids.includes(n.id)) n.velocity = 64;
                            }
                          })
                      }
                    ]);
                  } else {
                    const beat = Math.max(0, snapBeats(x / ppx + clip.offset, ui.snap));
                    const pitch = pitchAt(y);
                    openMenu(e.clientX, e.clientY, [
                      {
                        label: '在此创建音符',
                        action: () => {
                          const note: Note = {
                            id: `n_${Date.now()}`,
                            pitch,
                            start: beat,
                            length: ui.noteLength,
                            velocity: ui.velocityDefault
                          };
                          updateProject((p) => {
                            for (const t of p.tracks) {
                              const c = t.clips.find((z) => z.id === clip.id);
                              if (c && c.kind === 'midi') c.notes.push(note);
                            }
                          });
                          setUI({ selectedNoteIds: [note.id] });
                          previewNote(pitch, note.velocity);
                        }
                      },
                      {
                        label: '粘贴音符到此处',
                        action: () => pasteNotes(clip.id, beat)
                      },
                      {
                        label: '全选音符',
                        action: () => setUI({ selectedNoteIds: clip.notes.map((n) => n.id) })
                      },
                      { label: '量化全部音符', action: quantize }
                    ]);
                  }
                }}
              />
              <div className="pr-playhead" ref={playheadRef} />
            </div>
          </div>
          <div className="pr-velocity-wrap" style={{ height: 84 }}>
            <div className="pr-velocity-label">
              <span>力度</span>
              <span>127</span>
              <span>0</span>
            </div>
            <canvas ref={velRef} onPointerDown={onVelocityPointerDown} />
          </div>
          <div style={{ height: 100 }} />
        </div>
      </div>

      <div className="statusbar" style={{ borderTop: '1px solid var(--line)' }}>
        <span>点击空白创建音符 · 拖动移动 · 拖动右边缘调整时值 · Shift+拖动框选 · 滚轮调节力度</span>
        <div className="status-right">
          <span>
            {clip.notes.length} 音符 · 选中 {selected.size}
          </span>
          <span className="mono">
            力度均值{' '}
            {clip.notes.length
              ? Math.round(clip.notes.reduce((s, n) => s + n.velocity, 0) / clip.notes.length)
              : 0}
          </span>
          <span className="mono">{noteName(topPitch)} - {noteName(topPitch - pitchCount + 1)}</span>
        </div>
      </div>

      <input
        ref={midiInput}
        type="file"
        accept=".mid,.midi,audio/midi"
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) importMidiFiles(files, engine.position());
          e.target.value = '';
        }}
      />

      {marquee && (
        <div
          className="marquee"
          style={{
            position: 'fixed',
            left: marquee.left,
            top: marquee.top,
            width: marquee.width,
            height: marquee.height
          }}
        />
      )}
    </div>
  );
}
