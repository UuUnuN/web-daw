import { useTheme } from '../state/theme';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent
} from 'react';
import { useDAW } from '../state/store';
import { engine } from '../audio/engine';
import { getBuffer, getPeaks } from '../audio/assets';
import type { AudioClip, Clip, MidiClip, Track } from '../types';
import { TRACK_TYPE_LABEL } from '../types';
import { INSTRUMENTS } from '../audio/instruments';
import { clamp, gainToDb, uid } from '../utils/misc';
import { barLengthBeats, noteName, snapBeats } from '../utils/music';
import { makeEffect, makeMidiClip } from '../state/factory';
import { DRUM_PRESETS, createDrumClipFromPreset } from '../state/factory';
import {
  CopyIcon,
  ScissorsIcon,
  SlidersIcon,
  TrashIcon,
  ZoomIn,
  ZoomOut
} from './icons';

const HEADER_W = 208;

function useTimelineMetrics() {
  const project = useDAW((s) => s.project);
  const zoom = useDAW((s) => s.ui.zoom);
  let maxEnd = 0;
  for (const t of project.tracks) for (const c of t.clips) maxEnd = Math.max(maxEnd, c.start + c.length);
  const barLen = barLengthBeats(project.timeSigNum, project.timeSigDen);
  const bars = Math.max(project.lengthBars, Math.ceil(maxEnd / barLen) + 4, 16);
  const totalBeats = bars * barLen;
  return { px: zoom, totalBeats, barLen, width: totalBeats * zoom };
}

/* --------------------------------- clip view ------------------------------- */

const ClipView = memo(function ClipView({
  clip,
  track,
  px,
  selected,
  height,
  onPointerDown,
  onOpen,
  onContextMenu
}: {
  clip: Clip;
  track: Track;
  px: number;
  selected: boolean;
  height: number;
  onPointerDown: (e: ReactPointerEvent, track: Track, clip: Clip) => void;
  onOpen: (clip: Clip) => void;
  onContextMenu: (e: React.MouseEvent, track: Track, clip: Clip) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const project = useDAW((s) => s.project);
  const spb = 60 / project.bpm;
  const width = Math.max(2, clip.length * px);
  const innerH = Math.max(8, height - 15 - 8);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.min(6000, Math.max(1, Math.round(width)));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(innerH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, innerH);
    if (clip.kind === 'audio') {
      const peaks = getPeaks(clip.assetId);
      const buffer = getBuffer(clip.assetId);
      if (!peaks || !buffer) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.font = '9px sans-serif';
        ctx.fillText('音频资源缺失', 4, innerH / 2);
        return;
      }
      const dur = buffer.duration;
      const startSec = clip.reverse ? Math.max(0, dur - clip.offset - clip.length * spb) : clip.offset;
      const endSec = Math.min(dur, startSec + clip.length * spb);
      const total = peaks.min.length;
      const startIdx = Math.floor((startSec / dur) * total);
      const endIdx = Math.max(startIdx + 1, Math.floor((endSec / dur) * total));
      const mid = innerH / 2;
      ctx.fillStyle = 'rgba(6, 12, 20, 0.55)';
      for (let x = 0; x < w; x++) {
        const idx = Math.floor(startIdx + ((endIdx - startIdx) * x) / w);
        const lo = peaks.min[Math.min(total - 1, idx)] ?? 0;
        const hi = peaks.max[Math.min(total - 1, idx)] ?? 0;
        const y1 = mid - hi * mid * 0.92;
        const y2 = mid - lo * mid * 0.92;
        ctx.fillRect(x, y1, 1, Math.max(1, y2 - y1));
      }
      ctx.fillStyle = 'rgba(6, 12, 20, 0.22)';
      ctx.fillRect(0, mid - 0.5, w, 1);
    } else {
      const notes = clip.notes;
      if (notes.length === 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.font = '9px sans-serif';
        ctx.fillText('空 MIDI 片段 · 双击编辑', 5, innerH / 2 + 3);
        return;
      }
      let minP = 127;
      let maxP = 0;
      for (const n of notes) {
        minP = Math.min(minP, n.pitch);
        maxP = Math.max(maxP, n.pitch);
      }
      const range = Math.max(6, maxP - minP + 1);
      const rowH = Math.max(1.6, innerH / range);
      ctx.fillStyle = 'rgba(8, 15, 24, 0.72)';
      for (const n of notes) {
        const rel = n.start - clip.offset;
        if (rel < 0 || rel >= clip.length) continue;
        const x = (rel / clip.length) * w;
        const nw = Math.max(1.5, (Math.min(n.length, clip.length - rel) / clip.length) * w);
        const y = innerH - ((n.pitch - minP + 1) / range) * innerH;
        ctx.globalAlpha = 0.55 + (n.velocity / 127) * 0.45;
        ctx.fillRect(x, y, nw, Math.max(1.6, rowH - 0.6));
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    }
  }, [clip, width, innerH, spb]);

  return (
    <div
      className={`clip ${selected ? 'selected' : ''} ${clip.muted ? 'muted' : ''}`}
      data-clip-id={clip.id}
      style={{
        left: clip.start * px,
        width,
        background: `linear-gradient(180deg, ${track.color}f2 0%, ${track.color}aa 100%)`
      }}
      onPointerDown={(e) => onPointerDown(e, track, clip)}
      onContextMenu={(e) => onContextMenu(e, track, clip)}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onOpen(clip);
      }}
      title={`${clip.name} · ${clip.start.toFixed(2)} 拍开始 · 长 ${clip.length.toFixed(2)} 拍（双击打开编辑器）`}
    >
      <div className="clip-title">
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{clip.name}</span>
        {clip.loop && <span className="clip-loop-badge">LOOP</span>}
      </div>
      <canvas className="clip-canvas" ref={canvasRef} style={{ width: '100%', height: innerH }} />
      <div
        className="clip-handle l"
        data-handle="l"
        onPointerDown={(e) => onPointerDown(e, track, clip)}
      />
      <div
        className="clip-handle r"
        data-handle="r"
        onPointerDown={(e) => onPointerDown(e, track, clip)}
      />
    </div>
  );
});

/* -------------------------------- track head ------------------------------- */

function TrackHead({
  track,
  selected,
  index
}: {
  track: Track;
  selected: boolean;
  index: number;
}) {
  const updateProject = useDAW((s) => s.updateProject);
  const setUI = useDAW((s) => s.setUI);
  const armTrack = useDAW((s) => s.armTrack);
  const removeTrack = useDAW((s) => s.removeTrack);
  const duplicateTrack = useDAW((s) => s.duplicateTrack);
  const moveTrack = useDAW((s) => s.moveTrack);
  const openMenu = useDAW((s) => s.openMenu);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(track.name);

  useEffect(() => setDraft(track.name), [track.name]);

  const commitName = () => {
    const value = draft.trim() || track.name;
    if (value !== track.name) {
      updateProject((p) => {
        const t = p.tracks.find((x) => x.id === track.id);
        if (t) t.name = value;
      }, { coalesce: `track-name-${track.id}` });
    }
    setEditing(false);
  };

  return (
    <div
      className="track-head"
      data-track-head={track.id}
      onPointerDown={() => setUI({ selectedTrackId: track.id })}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('application/x-webdaw-track')) e.preventDefault();
      }}
      onDrop={(e) => {
        const from = e.dataTransfer.getData('application/x-webdaw-track');
        if (from !== '') {
          e.preventDefault();
          const fromIndex = Number(from);
          if (Number.isFinite(fromIndex) && fromIndex !== index) moveTrack(fromIndex, index);
        }
      }}
    >
      <div className="track-head-top">
        <label
          className="track-color"
          style={{ background: track.color, position: 'relative', cursor: 'pointer' }}
          title="点击更改轨道颜色"
        >
          <input
            type="color"
            value={track.color}
            onChange={(e) =>
              updateProject((p) => {
                const t = p.tracks.find((x) => x.id === track.id);
                if (t) t.color = e.target.value;
              }, { coalesce: `color-${track.id}` })
            }
            style={{ opacity: 0, width: 8, height: 8, position: 'absolute', left: 0, top: 0 }}
          />
        </label>
        <div className="track-title-wrap">
          {editing ? (
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitName();
                if (e.key === 'Escape') {
                  setDraft(track.name);
                  setEditing(false);
                }
              }}
              style={{ width: '100%', height: 20, fontSize: 11, padding: '1px 4px' }}
            />
          ) : (
            <div
              className="track-title"
              onDoubleClick={() => setEditing(true)}
              title="双击重命名"
            >
              {track.name}
            </div>
          )}
          <div
            className="track-sub"
            onClick={() => {
              setUI({
                selectedTrackId: track.id,
                view: track.type === 'drum' ? 'drums' : 'instrument'
              });
            }}
            style={{ cursor: 'pointer' }}
          >
            <span className="badge-type">{TRACK_TYPE_LABEL[track.type]}</span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {track.type === 'drum'
                ? ['808', '909', 'Acoustic'][Math.round(track.instrumentParams.kit ?? 0)] ?? 'Drum'
                : INSTRUMENTS[track.instrument]?.name ?? track.instrument}
            </span>
          </div>
        </div>
        <span
          className="track-grip"
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData('application/x-webdaw-track', String(index));
            e.dataTransfer.effectAllowed = 'move';
          }}
          title="拖动调整轨道顺序"
        >
          ⠿
        </span>
      </div>

      <div className="track-controls">
        <button
          className={`tbtn ${track.mute ? 'on-mute' : ''}`}
          onClick={() =>
            updateProject((p) => {
              const t = p.tracks.find((x) => x.id === track.id);
              if (t) t.mute = !t.mute;
            })
          }
          title="静音"
        >
          M
        </button>
        <button
          className={`tbtn ${track.solo ? 'on-solo' : ''}`}
          onClick={() =>
            updateProject((p) => {
              const t = p.tracks.find((x) => x.id === track.id);
              if (t) t.solo = !t.solo;
            })
          }
          title="独奏"
        >
          S
        </button>
        <button
          className={`tbtn ${track.armed ? 'on-arm' : ''}`}
          onClick={() => armTrack(track.id)}
          title={track.type === 'audio' ? '录音准备（麦克风）' : '录音准备（MIDI）'}
        >
          R
        </button>
        <button
          className={`tbtn fx ${track.effects.length ? 'on' : ''}`}
          onClick={() => setUI({ showEffects: true, effectsTrackId: track.id, view: 'mixer' })}
          title="打开效果器链"
        >
          FX{track.effects.length ? track.effects.length : ''}
        </button>
        <button
          className="tbtn"
          style={{ width: 18 }}
          title="轨道菜单"
          onClick={(e) => {
            e.stopPropagation();
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            openMenu(rect.left, rect.bottom + 2, [
              {
                label: '重命名',
                action: () => setEditing(true)
              },
              {
                label: '复制轨道',
                action: () => duplicateTrack(track.id)
              },
              { separator: true, label: '' },
              {
                label: '添加 EQ',
                action: () =>
                  updateProject((p) => {
                    const t = p.tracks.find((x) => x.id === track.id);
                    if (t) t.effects.push(makeEffect('eq'));
                  })
              },
              {
                label: '添加混响',
                action: () =>
                  updateProject((p) => {
                    const t = p.tracks.find((x) => x.id === track.id);
                    if (t) t.effects.push(makeEffect('reverb'));
                  })
              },
              {
                label: '打开效果器链',
                action: () => setUI({ showEffects: true, effectsTrackId: track.id, view: 'mixer' })
              },
              { separator: true, label: '' },
              {
                label: '删除轨道',
                danger: true,
                action: () => {
                  if (window.confirm(`删除轨道「${track.name}」及其 ${track.clips.length} 个片段？`)) {
                    removeTrack(track.id);
                  }
                }
              }
            ]);
          }}
        >
          ⋯
        </button>
      </div>

      <div className="track-params">
        <div className="mini-slider">
          <input
            type="range"
            min={0}
            max={1.4}
            step={0.005}
            value={track.volume}
            onChange={(e) =>
              updateProject((p) => {
                const t = p.tracks.find((x) => x.id === track.id);
                if (t) t.volume = Number(e.target.value);
              }, { coalesce: `vol-${track.id}` })
            }
            title={`音量 ${gainToDb(track.volume).toFixed(1)} dB`}
          />
          <span className="mono">{gainToDb(track.volume).toFixed(0)}dB</span>
        </div>
        <div className="mini-slider" style={{ flex: '0 0 66px' }}>
          <span style={{ width: 16 }}>声像</span>
          <input
            type="range"
            min={-1}
            max={1}
            step={0.01}
            value={track.pan}
            onChange={(e) =>
              updateProject((p) => {
                const t = p.tracks.find((x) => x.id === track.id);
                if (t) t.pan = Number(e.target.value);
              }, { coalesce: `pan-${track.id}` })
            }
            title={`声像 ${track.pan === 0 ? 'C' : track.pan < 0 ? `L${Math.round(-track.pan * 100)}` : `R${Math.round(track.pan * 100)}`}`}
          />
        </div>
      </div>
      {selected && <span style={{ display: 'none' }}>{track.id}</span>}
    </div>
  );
}

/* --------------------------------- playhead -------------------------------- */

function PlayheadLine({ px, scrollRef }: { px: number; scrollRef: React.RefObject<HTMLDivElement> }) {
  const ref = useRef<HTMLDivElement>(null);
  const follow = useDAW((s) => s.ui.followPlayhead);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const el = ref.current;
      if (el) {
        const beat = engine.position();
        el.style.transform = `translateX(${HEADER_W + beat * px}px)`;
        const scroller = scrollRef.current;
        if (follow && scroller && engine.playing) {
          const x = HEADER_W + beat * px;
          const viewLeft = scroller.scrollLeft;
          const viewRight = viewLeft + scroller.clientWidth;
          if (x > viewRight - 90) {
            scroller.scrollLeft = x - scroller.clientWidth + 160;
          } else if (x < viewLeft + HEADER_W + 20) {
            scroller.scrollLeft = Math.max(0, x - HEADER_W - 40);
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [px, follow, scrollRef]);
  return <div className="playhead" ref={ref} style={{ left: 0 }} />;
}

/* ---------------------------------- ruler ---------------------------------- */

function RulerCanvas({ px, totalBeats, barLen }: { px: number; totalBeats: number; barLen: number }) {
  const palette = useTheme(s => s.canvas);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(totalBeats * px));
    const h = 40;
    canvas.width = Math.round(w * dpr);
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = palette.ruler;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = palette.grid(0.035);
    ctx.fillRect(0, 9, w, 1);
    const barPx = px * barLen;
    const showBeats = px > 16;
    const showSub = px > 52;
    ctx.font = '9px ui-monospace, monospace';
    for (let b = 0; b <= totalBeats; b++) {
      const x = b * px;
      const isBar = Math.abs(b % barLen) < 1e-6;
      if (isBar) {
        ctx.fillStyle = palette.grid(0.28);
        ctx.fillRect(Math.round(x), 9, 1, h - 9);
        if (barPx > 26) {
          ctx.fillStyle = palette.label;
          ctx.fillText(String(Math.floor(b / barLen + 1e-6) + 1), x + 4, 22);
        }
      } else if (showBeats) {
        ctx.fillStyle = palette.grid(0.14);
        ctx.fillRect(Math.round(x), 30, 1, h - 30);
      }
      if (showSub) {
        for (let s = 1; s < 4; s++) {
          const sx = x + (px * s) / 4;
          if (sx > w) break;
          ctx.fillStyle = palette.grid(0.06);
          ctx.fillRect(Math.round(sx), 35, 1, h - 35);
        }
      }
    }
    // bottom border
    ctx.fillStyle = palette.line;
    ctx.fillRect(0, h - 1, w, 1);
  }, [palette, px, totalBeats, barLen]);
  return <canvas ref={ref} style={{ pointerEvents: 'none' }} />;
}

/* -------------------------------- arrangement ------------------------------ */

interface DragOrigin {
  clipId: string;
  trackId: string;
  start: number;
  length: number;
  offset: number;
  kind: 'audio' | 'midi';
}

interface DragState {
  mode: 'move' | 'resize-l' | 'resize-r';
  startX: number;
  startY: number;
  px: number;
  spb: number;
  anchorTrackId: string;
  origins: DragOrigin[];
  moved: boolean;
  targetTrackId: string | null;
}

export function Arrangement() {
  const palette = useTheme(s => s.canvas);
  const project = useDAW((s) => s.project);
  const ui = useDAW((s) => s.ui);
  const setUI = useDAW((s) => s.setUI);
  const updateProject = useDAW((s) => s.updateProject);
  const beginGesture = useDAW((s) => s.beginGesture);
  const endGesture = useDAW((s) => s.endGesture);
  const addTrack = useDAW((s) => s.addTrack);
  const addClip = useDAW((s) => s.addClip);
  const deleteClips = useDAW((s) => s.deleteClips);
  const duplicateClips = useDAW((s) => s.duplicateClips);
  const copyClips = useDAW((s) => s.copyClips);
  const splitClip = useDAW((s) => s.splitClip);
  const toast = useDAW((s) => s.toast);
  const openMenu = useDAW((s) => s.openMenu);
  const { px, totalBeats, barLen, width } = useTimelineMetrics();
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [dropTrackId, setDropTrackId] = useState<string | null>(null);
  const [marquee, setMarquee] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const selectedClips = useMemo(() => new Set(ui.selectedClipIds), [ui.selectedClipIds]);
  const hasClips = project.tracks.some((t) => t.clips.length > 0);

  const laneStyle = useMemo<CSSProperties>(() => {
    const barPx = px * barLen;
    const sub = ui.snap > 0 ? ui.snap : 0.25;
    const subPx = px * sub;
    const layers = [
      'linear-gradient(90deg, ' + palette.grid(0.10) + ' 1px, transparent 1px)',
      'linear-gradient(90deg, ' + palette.grid(0.045) + ' 1px, transparent 1px)'
    ];
    const sizes = [`${barPx}px 100%`, `${px}px 100%`];
    if (subPx >= 6 && sub < 1) {
      layers.push('linear-gradient(90deg, ' + palette.grid(0.025) + ' 1px, transparent 1px)');
      sizes.push(`${subPx}px 100%`);
    }
    return { backgroundImage: layers.join(','), backgroundSize: sizes.join(',') };
  }, [palette, px, barLen, ui.snap]);

  const seekFromClientX = useCallback(
    (clientX: number) => {
      const rect = contentRef.current?.getBoundingClientRect();
      if (!rect) return;
      const beats = Math.max(0, (clientX - rect.left - HEADER_W) / px);
      const snapped = ui.snap > 0 ? snapBeats(beats, ui.snap) : beats;
      engine.seek(snapped);
    },
    [px, ui.snap]
  );

  const onClipPointerDown = useCallback(
    (e: ReactPointerEvent, track: Track, clip: Clip) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      const state = useDAW.getState();
      const current = state.ui.selectedClipIds;
      const additive = e.ctrlKey || e.metaKey || e.shiftKey;
      let nextSelected: string[];
      if (additive) {
        nextSelected = current.includes(clip.id)
          ? current.filter((id) => id !== clip.id)
          : [...current, clip.id];
      } else if (!current.includes(clip.id)) {
        nextSelected = [clip.id];
      } else {
        nextSelected = current;
      }
      state.setUI({ selectedClipIds: nextSelected, selectedTrackId: track.id });
      if (nextSelected.length === 0) return;

      const handle = (e.target as HTMLElement).dataset.handle;
      const origins: DragOrigin[] = [];
      for (const t of state.project.tracks) {
        for (const c of t.clips) {
          if (nextSelected.includes(c.id)) {
            origins.push({
              clipId: c.id,
              trackId: t.id,
              start: c.start,
              length: c.length,
              offset: c.offset,
              kind: c.kind
            });
          }
        }
      }
      const anchor = origins.find((o) => o.clipId === clip.id) ?? origins[0];
      if (!anchor) return;
      // keep the clip being edited first so resize operations target it
      const ordered = [anchor, ...origins.filter((o) => o.clipId !== anchor.clipId)];
      origins.length = 0;
      origins.push(...ordered);
      dragRef.current = {
        mode: handle === 'l' ? 'resize-l' : handle === 'r' ? 'resize-r' : 'move',
        startX: e.clientX,
        startY: e.clientY,
        px,
        spb: 60 / state.project.bpm,
        anchorTrackId: track.id,
        origins,
        moved: false,
        targetTrackId: null
      };
      beginGesture();

      const onMove = (ev: PointerEvent) => {
        const drag = dragRef.current;
        if (!drag) return;
        const dx = (ev.clientX - drag.startX) / drag.px;
        if (Math.abs(ev.clientX - drag.startX) > 2) drag.moved = true;
        const grid = useDAW.getState().ui.snap;
        const update = useDAW.getState().updateProject;

        if (drag.mode === 'move') {
          const anchorOrigin = drag.origins.find((o) => o.trackId === drag.anchorTrackId) ?? drag.origins[0];
          const targetStart = Math.max(0, snapBeats(anchorOrigin.start + dx, grid));
          let delta = targetStart - anchorOrigin.start;
          for (const o of drag.origins) if (o.start + delta < 0) delta = -o.start;
          update((p) => {
            for (const o of drag.origins) {
              const t = p.tracks.find((x) => x.id === o.trackId);
              const c = t?.clips.find((x) => x.id === o.clipId);
              if (c) c.start = Math.max(0, o.start + delta);
            }
          }, { history: false });

          if (drag.origins.length === 1) {
            const el = document.elementFromPoint(ev.clientX, ev.clientY);
            const laneEl = el?.closest('[data-lane-track]') as HTMLElement | null;
            const targetId = laneEl?.dataset.laneTrack ?? null;
            if (targetId !== drag.targetTrackId) {
              drag.targetTrackId = targetId;
              setDropTrackId(targetId);
            }
          }
        } else {
          const origin = drag.origins[0];
          update((p) => {
            const t = p.tracks.find((x) => x.id === origin.trackId);
            const c = t?.clips.find((x) => x.id === origin.clipId);
            if (!c) return;
            if (drag.mode === 'resize-r') {
              const end = Math.max(
                origin.start + 0.25,
                snapBeats(origin.start + origin.length + dx, grid)
              );
              c.length = end - origin.start;
            } else {
              const newStart = clamp(
                snapBeats(origin.start + dx, grid),
                0,
                origin.start + origin.length - 0.25
              );
              const delta = newStart - origin.start;
              c.start = newStart;
              c.length = origin.length - delta;
              c.offset = Math.max(0, origin.offset + (origin.kind === 'audio' ? delta * drag.spb : delta));
            }
          }, { history: false });
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        const drag = dragRef.current;
        dragRef.current = null;
        setDropTrackId(null);
        if (drag && drag.mode === 'move' && drag.origins.length === 1 && drag.targetTrackId) {
          const origin = drag.origins[0];
          if (drag.targetTrackId !== origin.trackId) {
            const state2 = useDAW.getState();
            const target = state2.project.tracks.find((t) => t.id === drag.targetTrackId);
            const compatible =
              target && (origin.kind === 'audio' ? target.type === 'audio' : target.type !== 'audio');
            if (compatible) {
              state2.updateProject((p) => {
                const src = p.tracks.find((t) => t.id === origin.trackId);
                const dst = p.tracks.find((t) => t.id === drag.targetTrackId);
                const c = src?.clips.find((x) => x.id === origin.clipId);
                if (!src || !dst || !c) return;
                src.clips = src.clips.filter((x) => x.id !== c.id);
                dst.clips.push(c);
              }, { history: false });
            }
          }
        }
        endGesture('编辑片段');
        if (drag?.moved) useDAW.getState().toast('片段已更新');
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [px, beginGesture, endGesture]
  );

  const openClip = useCallback(
    (clip: Clip) => {
      if (clip.kind === 'midi') {
        setUI({ view: 'piano', editingClipId: clip.id, selectedClipIds: [clip.id] });
      } else {
        setUI({ view: 'audio', selectedClipIds: [clip.id] });
      }
    },
    [setUI]
  );

  const openClipMenu = useCallback(
    (e: React.MouseEvent, track: Track, clip: Clip) => {
      e.preventDefault();
      e.stopPropagation();
      const state = useDAW.getState();
      if (!state.ui.selectedClipIds.includes(clip.id)) {
        state.setUI({ selectedClipIds: [clip.id], selectedTrackId: track.id });
      }
      const beat = engine.position();
      const inside = beat > clip.start && beat < clip.start + clip.length;
      state.openMenu(e.clientX, e.clientY, [
        { label: '打开编辑器', action: () => openClip(clip) },
        {
          label: '重命名片段',
          action: () => {
            const name = window.prompt('片段名称', clip.name);
            if (!name) return;
            state.updateProject((pr) => {
              for (const t of pr.tracks) {
                const c = t.clips.find((x) => x.id === clip.id);
                if (c) c.name = name.trim().slice(0, 60);
              }
            });
          }
        },
        {
          label: '在播放头分割',
          disabled: !inside,
          action: () => state.splitClip(clip.id, beat)
        },
        {
          label: '循环此片段',
          action: () =>
            state.updateProject((pr) => {
              for (const t of pr.tracks) {
                const c = t.clips.find((x) => x.id === clip.id);
                if (c) c.loop = !c.loop;
              }
            })
        },
        {
          label: clip.muted ? '取消静音' : '静音片段',
          action: () =>
            state.updateProject((pr) => {
              for (const t of pr.tracks) {
                const c = t.clips.find((x) => x.id === clip.id);
                if (c) c.muted = !c.muted;
              }
            })
        },
        { separator: true, label: '' },
        { label: '复制片段', action: () => state.duplicateClips([clip.id]) },
        {
          label: '删除片段',
          danger: true,
          action: () => state.deleteClips([clip.id])
        }
      ]);
    },
    [openClip]
  );

  /* wheel zoom */
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const handler = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const state = useDAW.getState();
      const oldPx = state.ui.zoom;
      const rect = scroller.getBoundingClientRect();
      const localX = e.clientX - rect.left + scroller.scrollLeft - HEADER_W;
      const beat = localX / oldPx;
      const next = clamp(oldPx * (e.deltaY < 0 ? 1.12 : 0.89), 6, 160);
      state.setUI({ zoom: next });
      requestAnimationFrame(() => {
        scroller.scrollLeft = Math.max(0, beat * next + HEADER_W - (e.clientX - rect.left));
      });
    };
    scroller.addEventListener('wheel', handler, { passive: false });
    return () => scroller.removeEventListener('wheel', handler);
  }, []);

  /* lane background interactions: marquee + seek + create clip */
  const onLanePointerDown = (e: ReactPointerEvent, track: Track) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('.clip')) return;
    const scroll = scrollRef.current;
    const content = contentRef.current;
    if (!scroll || !content) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    setUI({ selectedTrackId: track.id });

    const onMove = (ev: PointerEvent) => {
      if (!dragging && (Math.abs(ev.clientX - startX) > 4 || Math.abs(ev.clientY - startY) > 4)) {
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
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setMarquee(null);
      if (dragging) {
        const rect = {
          left: Math.min(startX, ev.clientX),
          top: Math.min(startY, ev.clientY),
          right: Math.max(startX, ev.clientX),
          bottom: Math.max(startY, ev.clientY)
        };
        const ids: string[] = [];
        document.querySelectorAll<HTMLElement>('[data-clip-id]').forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.right > rect.left && r.left < rect.right && r.bottom > rect.top && r.top < rect.bottom) {
            ids.push(el.dataset.clipId!);
          }
        });
        setUI({ selectedClipIds: ids });
        if (ids.length > 0) toast(`已选择 ${ids.length} 个片段`);
      } else {
        const contentRect = content.getBoundingClientRect();
        const beats = Math.max(0, (ev.clientX - contentRect.left - HEADER_W) / px);
        const snapped = ui.snap > 0 ? snapBeats(beats, ui.snap) : beats;
        engine.seek(snapped);
        setUI({ selectedClipIds: [] });
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const createClipAt = (track: Track, beat: number) => {
    if (track.type === 'audio') {
      toast('音频轨需要导入音频后才能创建片段');
      return;
    }
    const length = barLen;
    const start = Math.max(0, snapBeats(beat, barLen));
    const clip = makeMidiClip(
      track.type === 'drum' ? 'Drum Pattern' : 'MIDI 片段',
      start,
      length,
      []
    );
    addClip(track.id, clip);
    setUI({ editingClipId: clip.id, selectedClipIds: [clip.id], view: 'piano' });
  };

  const onLaneDoubleClick = (e: React.MouseEvent, track: Track) => {
    if ((e.target as HTMLElement).closest('.clip')) return;
    const rect = contentRef.current?.getBoundingClientRect();
    if (!rect) return;
    const beats = Math.max(0, (e.clientX - rect.left - HEADER_W) / px);
    createClipAt(track, beats);
  };

  const onDrop = (e: React.DragEvent, track: Track) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData('application/x-webdaw');
    if (!raw) return;
    const rect = contentRef.current?.getBoundingClientRect();
    if (!rect) return;
    const beat = Math.max(0, snapBeats((e.clientX - rect.left - HEADER_W) / px, ui.snap || 0.25));
    try {
      const payload = JSON.parse(raw) as { type: string; id: string };
      const state = useDAW.getState();
      if (payload.type === 'audio') {
        const meta = state.assets.find((a) => a.id === payload.id);
        if (!meta) return;
        let trackId = track.id;
        if (track.type !== 'audio') {
          trackId = addTrack('audio', { name: meta.name.slice(0, 20) });
        }
        const length = Math.max(0.25, (meta.duration * state.project.bpm) / 60);
        addClip(trackId, {
          id: uid('clip'),
          kind: 'audio',
          name: meta.name,
          start: beat,
          length,
          offset: 0,
          loop: false,
          muted: false,
          assetId: meta.id,
          gain: 1,
          pan: 0,
          fadeIn: 0.005,
          fadeOut: 0.01,
          reverse: false
        });
        toast('音频片段已添加', 'success');
      } else if (payload.type === 'midi-clip') {
        const source = state.project.tracks.flatMap((t) => t.clips).find((c) => c.id === payload.id);
        if (!source || source.kind !== 'midi') return;
        let trackId = track.id;
        if (track.type === 'audio') {
          trackId = addTrack('instrument', { name: '乐器轨' });
          track = useDAW.getState().project.tracks.find((t) => t.id === trackId)!;
        }
        addClip(trackId, {
          ...source,
          id: uid('clip'),
          start: beat,
          notes: source.notes.map((n) => ({ ...n, id: uid('note') }))
        });
        toast('MIDI 片段已复制到时间轴', 'success');
      } else if (payload.type === 'instrument') {
        const id = addTrack('instrument', { name: INSTRUMENTS[payload.id]?.name ?? '乐器', instrument: payload.id });
        addClip(id, makeMidiClip('MIDI 片段', beat, barLen, []));
        setUI({ selectedTrackId: id });
        toast('已创建乐器轨', 'success');
      } else if (payload.type === 'drum-preset' || payload.type === 'drum-kit') {
        const preset =
          payload.type === 'drum-preset'
            ? DRUM_PRESETS.find((p) => p.id === payload.id)
            : DRUM_PRESETS[0];
        if (!preset) return;
        let trackId = track.id;
        if (track.type !== 'drum') {
          trackId = addTrack('drum', { name: payload.type === 'drum-kit' ? `Kit ${payload.id}` : preset.name, instrument: 'drums' });
        }
        if (payload.type === 'drum-kit') {
          updateProject((p) => {
            const t = p.tracks.find((x) => x.id === trackId);
            if (t) t.instrumentParams.kit = Number(payload.id);
          });
        }
        addClip(trackId, createDrumClipFromPreset(preset, beat, 1, barLen));
        toast('鼓组片段已添加', 'success');
      }
    } catch (err) {
      console.warn('拖放失败', err);
    }
  };

  const onRulerPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const area = e.currentTarget as HTMLElement;
    const rect = area.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const beatAt = (clientX: number) => {
      const b = Math.max(0, (clientX - rect.left) / px);
      return ui.snap > 0 ? snapBeats(b, ui.snap) : b;
    };

    if (y < 10) {
      // loop region drag
      const beat = beatAt(e.clientX);
      const loop = project.loop;
      const startX = loop.start * px;
      const endX = loop.end * px;
      const localX = e.clientX - rect.left;
      const mode =
        Math.abs(localX - startX) < 7 ? 'start' : Math.abs(localX - endX) < 7 ? 'end' : 'new';
      beginGesture();
      const anchor = beat;
      const startClientX = e.clientX;
      let moved = false;
      const move = (ev: PointerEvent) => {
        if (!moved && Math.abs(ev.clientX - startClientX) < 3) return;
        moved = true;
        const b = beatAt(ev.clientX);
        const s = useDAW.getState();
        s.updateProject((p) => {
          p.loop.enabled = true;
          if (mode === 'start') {
            p.loop.start = Math.max(0, Math.min(b, p.loop.end - 0.5));
          } else if (mode === 'end') {
            p.loop.end = Math.max(b, p.loop.start + 0.5);
          } else {
            p.loop.start = Math.min(anchor, b);
            p.loop.end = Math.max(anchor, b);
            if (p.loop.end - p.loop.start < 0.5) p.loop.end = p.loop.start + 0.5;
          }
        }, { history: false });
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (moved) endGesture('设置循环区间');
        else useDAW.getState().endGesture();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      return;
    }

    const seek = (clientX: number) => {
      const b = beatAt(clientX);
      engine.seek(b);
    };
    seek(e.clientX);
    const move = (ev: PointerEvent) => seek(ev.clientX);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const addTrackOfType = (type: 'audio' | 'instrument' | 'drum') => {
    if (type === 'drum') {
      addTrack('drum', { name: '鼓组', instrument: 'drums' });
    } else if (type === 'instrument') {
      addTrack('instrument', { name: '乐器', instrument: 'piano' });
    } else {
      addTrack('audio', { name: '音频轨' });
      toast('已创建音频轨，请导入音频或录音');
    }
  };

  const emptyTrackCount = project.tracks.length;

  return (
    <div className="arrange">
      <div className="arrange-toolbar">
        <button className="btn small" onClick={() => addTrackOfType('audio')} title="新建音频轨">
          + 音频
        </button>
        <button className="btn small" onClick={() => addTrackOfType('instrument')} title="新建乐器轨">
          + 乐器
        </button>
        <button className="btn small" onClick={() => addTrackOfType('drum')} title="新建鼓组轨">
          + 鼓组
        </button>
        <div className="toolbar-sep" />
        <button
          className="btn small"
          onClick={() => {
            const track =
              project.tracks.find((t) => t.id === ui.selectedTrackId) ??
              project.tracks.find((t) => t.type !== 'audio');
            if (!track) {
              toast('请先创建乐器轨或鼓组轨', 'error');
              return;
            }
            createClipAt(track, engine.position());
          }}
          title="在播放头位置为选中轨道创建 1 小节 MIDI 片段"
        >
          + MIDI 片段
        </button>
        <div className="toolbar-sep" />
        <span className="toolbar-label">吸附</span>
        <select
          className="select-mini"
          value={ui.snap}
          onChange={(e) => setUI({ snap: Number(e.target.value) })}
          title="网格吸附"
        >
          <option value={0}>关闭</option>
          <option value={barLen}>1 小节</option>
          <option value={1}>1 拍</option>
          <option value={0.5}>1/8</option>
          <option value={0.25}>1/16</option>
          <option value={0.125}>1/32</option>
        </select>
        <div className="toolbar-sep" />
        <button
          className="icon-btn"
          title="在当前播放头分割选中片段"
          onClick={() => {
            const ids = ui.selectedClipIds.length
              ? ui.selectedClipIds
              : project.tracks.flatMap((t) => t.clips.map((c) => c.id));
            const beat = engine.position();
            let count = 0;
            for (const id of ids) {
              const found = project.tracks.flatMap((t) => t.clips).find((c) => c.id === id);
              if (found && beat > found.start && beat < found.start + found.length) count++;
            }
            if (count === 0) {
              toast('播放头不在任何选中片段内部', 'error');
              return;
            }
            ids.forEach((id) => splitClip(id, beat));
          }}
        >
          <ScissorsIcon size={14} />
        </button>
        <button
          className="icon-btn"
          title="复制选中片段（Ctrl+D）"
          onClick={() => duplicateClips(ui.selectedClipIds)}
          disabled={ui.selectedClipIds.length === 0}
        >
          <CopyIcon size={14} />
        </button>
        <button
          className="icon-btn"
          title="删除选中片段（Delete）"
          onClick={() => deleteClips(ui.selectedClipIds)}
          disabled={ui.selectedClipIds.length === 0}
        >
          <TrashIcon size={14} />
        </button>
        <button
          className="icon-btn"
          title="选中片段的效果器"
          onClick={() => {
            const trackId = ui.selectedTrackId ?? project.tracks[0]?.id ?? null;
            setUI({ showEffects: true, effectsTrackId: trackId, view: 'mixer' });
          }}
        >
          <SlidersIcon size={14} />
        </button>
        <div className="spacer" />
        <span className="toolbar-label optional mono">
          {ui.selectedClipIds.length > 0
            ? `选中 ${ui.selectedClipIds.length} 片段`
            : `${project.tracks.length} 轨`}
        </span>
        <div className="toolbar-sep" />
        <button
          className="icon-btn"
          title="缩小"
          onClick={() => setUI({ zoom: clamp(ui.zoom * 0.85, 6, 160) })}
        >
          <ZoomOut size={14} />
        </button>
        <input
          type="range"
          min={6}
          max={160}
          step={1}
          value={ui.zoom}
          style={{ width: 80 }}
          onChange={(e) => setUI({ zoom: Number(e.target.value) })}
          title="时间轴缩放"
        />
        <button
          className="icon-btn"
          title="放大"
          onClick={() => setUI({ zoom: clamp(ui.zoom * 1.15, 6, 160) })}
        >
          <ZoomIn size={14} />
        </button>
      </div>

      <div className="timeline-scroll" ref={scrollRef}>
        <div className="timeline-content" ref={contentRef} style={{ width: HEADER_W + width + 120 }}>
          <div className="ruler-wrap" style={{ width: HEADER_W + width + 120 }}>
            <div className="ruler-corner">
              <span>小节 / 拍</span>
              <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
                <button
                  className="icon-btn"
                  style={{ width: 18, height: 16 }}
                  title="全选所有片段"
                  onClick={() => useDAW.getState().selectAllClips()}
                >
                  ⬚
                </button>
              </span>
            </div>
            <div
              className="ruler-area"
              style={{ width, position: 'relative' }}
              onPointerDown={onRulerPointerDown}
              onContextMenu={(e) => {
                e.preventDefault();
                openMenu(e.clientX, e.clientY, [
                  {
                    label: '设置循环为整个工程',
                    action: () =>
                      updateProject((p) => {
                        p.loop.enabled = true;
                        p.loop.start = 0;
                        p.loop.end = Math.ceil(
                          Math.max(
                            ...p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.length)),
                            p.timeSigNum * 4
                          ) / barLengthBeats(p.timeSigNum, p.timeSigDen)
                        ) * barLengthBeats(p.timeSigNum, p.timeSigDen);
                      })
                  },
                  {
                    label: '设置循环为 4 小节',
                    action: () =>
                      updateProject((p) => {
                        p.loop.enabled = true;
                        p.loop.start = 0;
                        p.loop.end = barLengthBeats(p.timeSigNum, p.timeSigDen) * 4;
                      })
                  },
                  {
                    label: '关闭循环',
                    action: () =>
                      updateProject((p) => {
                        p.loop.enabled = false;
                      })
                  }
                ]);
              }}
            >
              <RulerCanvas px={px} totalBeats={totalBeats} barLen={barLen} />
              <div className="loop-strip">
                <div
                  className={`loop-region-bar ${project.loop.enabled ? '' : 'off'}`}
                  style={{
                    left: project.loop.start * px,
                    width: Math.max(4, (project.loop.end - project.loop.start) * px)
                  }}
                >
                  <div className="loop-handle" style={{ left: -2 }} />
                  <div className="loop-handle" style={{ right: -2 }} />
                </div>
              </div>
            </div>
          </div>

          {project.tracks.map((track, index) => (
            <div
              key={track.id}
              className={`track-row ${ui.selectedTrackId === track.id ? 'selected' : ''} ${
                dropTrackId === track.id ? 'drop-target' : ''
              }`}
              style={{ height: track.height }}
              data-track-row={track.id}
            >
              <TrackHead track={track} selected={ui.selectedTrackId === track.id} index={index} />
              <div
                className={`track-lane ${track.type}`}
                data-lane-track={track.id}
                style={{ ...laneStyle, height: track.height }}
                onPointerDown={(e) => onLanePointerDown(e, track)}
                onDoubleClick={(e) => onLaneDoubleClick(e, track)}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('application/x-webdaw')) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                  }
                }}
                onDrop={(e) => onDrop(e, track)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  const rect = contentRef.current?.getBoundingClientRect();
                  const beat = rect ? Math.max(0, (e.clientX - rect.left - HEADER_W) / px) : 0;
                  openMenu(e.clientX, e.clientY, [
                    { label: '在此处创建 MIDI 片段', action: () => createClipAt(track, beat), disabled: track.type === 'audio' },
                    { label: '定位播放头到此处', action: () => engine.seek(beat) },
                    { separator: true, label: '' },
                    { label: '新建乐器轨', action: () => addTrackOfType('instrument') },
                    { label: '新建鼓组轨', action: () => addTrackOfType('drum') },
                    { label: '新建音频轨', action: () => addTrackOfType('audio') }
                  ]);
                }}
              >
                {project.loop.enabled && (
                  <div
                    className="loop-overlay"
                    style={{
                      left: project.loop.start * px,
                      width: Math.max(0, (project.loop.end - project.loop.start) * px)
                    }}
                  />
                )}
                {track.clips.map((clip) => (
                  <ClipView
                    key={clip.id}
                    clip={clip}
                    track={track}
                    px={px}
                    selected={selectedClips.has(clip.id)}
                    height={track.height}
                    onPointerDown={onClipPointerDown}
                    onOpen={openClip}
                    onContextMenu={openClipMenu}
                  />
                ))}
              </div>
            </div>
          ))}

          <PlayheadLine px={px} scrollRef={scrollRef} />
        </div>
      </div>

      {!hasClips && (
        <div className="timeline-empty">
          <div className="empty-card">
            <h3>{emptyTrackCount === 0 ? '创建一个轨道开始创作' : '时间轴还是空的'}</h3>
            <p>
              {emptyTrackCount === 0
                ? '添加乐器轨或鼓组轨编写 MIDI，或导入音频文件。'
                : '在轨道空白处双击创建 MIDI 片段，或把左侧资源拖到时间轴；也可以浏览示例工程试听。'}
            </p>
            <div className="empty-actions">
              <button className="btn small primary" onClick={() => addTrackOfType('instrument')}>
                + 乐器轨
              </button>
              <button className="btn small" onClick={() => addTrackOfType('drum')}>
                + 鼓组轨
              </button>
              <button className="btn small" onClick={() => setUI({ demoDialogOpen: true })}>
                浏览示例工程
              </button>
            </div>
          </div>
        </div>
      )}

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
