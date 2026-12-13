import { useTheme } from '../state/theme';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDAW } from '../state/store';
import { engine } from '../audio/engine';
import { getBuffer, getPeaks, getReversedBuffer } from '../audio/assets';
import type { AudioClip, Track } from '../types';
import { clamp, gainToDb } from '../utils/misc';
import { barLengthBeats, formatTime } from '../utils/music';
import { ScissorsIcon, CopyIcon, PauseIcon, PlayIcon, StopIcon, UploadIcon, ZoomIn } from './icons';
import { Knob, ParamSlider } from './ui';

export function AudioEditor() {
  const palette = useTheme(s => s.canvas);
  const project = useDAW((s) => s.project);
  const ui = useDAW((s) => s.ui);
  const setUI = useDAW((s) => s.setUI);
  const updateProject = useDAW((s) => s.updateProject);
  const beginGesture = useDAW((s) => s.beginGesture);
  const endGesture = useDAW((s) => s.endGesture);
  const splitClip = useDAW((s) => s.splitClip);
  const duplicateClips = useDAW((s) => s.duplicateClips);
  const importAudioFiles = useDAW((s) => s.importAudioFiles);
  const assets = useDAW((s) => s.assets);
  const toast = useDAW((s) => s.toast);

  const audioClips = useMemo(
    () =>
      project.tracks.flatMap((t) =>
        t.clips.filter((c): c is AudioClip => c.kind === 'audio').map((c) => ({ track: t, clip: c }))
      ),
    [project.tracks]
  );

  const active = useMemo(() => {
    const byId = audioClips.find((a) => a.clip.id === ui.selectedClipIds[0]);
    return byId ?? audioClips[0] ?? null;
  }, [audioClips, ui.selectedClipIds]);
  const clipInfo = active as { track: Track; clip: AudioClip } | null;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const startInfo = useRef({ ctxTime: 0, offset: 0, duration: 0, playing: false });
  const [width, setWidth] = useState(800);
  const [playing, setPlaying] = useState(false);
  const [pausedAt, setPausedAt] = useState(0);
  const [importing, setImporting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const clip = clipInfo?.clip ?? null;
  const track = clipInfo?.track ?? null;
  const buffer = clip ? getBuffer(clip.assetId) : undefined;
  const spb = 60 / project.bpm;
  const clipDurSec = clip ? clip.length * spb : 0;
  const assetDur = buffer?.duration ?? 0;

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(320, wrap.clientWidth - 20)));
    ro.observe(wrap);
    setWidth(Math.max(320, wrap.clientWidth - 20));
    return () => ro.disconnect();
  }, []);

  /* stop preview on clip change / unmount */
  const stopPreview = useCallback((keepPosition = false) => {
    const src = sourceRef.current;
    if (src) {
      try {
        src.stop();
      } catch {
        /* noop */
      }
      src.disconnect();
    }
    sourceRef.current = null;
    if (gainRef.current) {
      gainRef.current.disconnect();
      gainRef.current = null;
    }
    startInfo.current.playing = false;
    setPlaying(false);
    if (!keepPosition) {
      setPausedAt(0);
      if (overlayRef.current) overlayRef.current.style.left = '0px';
    }
  }, []);

  useEffect(() => {
    stopPreview();
    setPausedAt(0);
  }, [clip?.id, stopPreview]);

  useEffect(() => () => stopPreview(), [stopPreview]);

  /* position updates */
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => {
      const ctx = engine.ctx;
      if (ctx && startInfo.current.playing) {
        const elapsed = ctx.currentTime - startInfo.current.ctxTime;
        const pos = startInfo.current.offset + Math.max(0, elapsed);
        if (pos >= clipDurSec) {
          stopPreview();
          return;
        }
        if (overlayRef.current) {
          const x = (pos / Math.max(0.001, assetDur)) * width;
          overlayRef.current.style.left = `${clamp(x, 0, width)}px`;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, assetDur, width, clipDurSec, stopPreview]);

  /* draw waveform */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const h = 170;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${h}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, h);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, width, h);
    // time grid
    if (assetDur > 0) {
      const step = assetDur > 60 ? 10 : assetDur > 20 ? 5 : assetDur > 8 ? 1 : 0.5;
      ctx.fillStyle = palette.grid(0.05);
      ctx.font = '8px ui-monospace, monospace';
      for (let t = 0; t <= assetDur; t += step) {
        const x = (t / assetDur) * width;
        ctx.fillRect(Math.round(x), 0, 1, h);
        ctx.fillStyle = palette.label;
        ctx.fillText(formatTime(t).slice(0, 5), x + 3, 10);
        ctx.fillStyle = palette.grid(0.05);
      }
    }
    const peaks = clip ? getPeaks(clip.assetId) : undefined;
    if (!peaks || assetDur <= 0) {
      ctx.fillStyle = '#5b6a7c';
      ctx.font = '12px sans-serif';
      ctx.fillText('音频资源缺失或尚未解码', 20, h / 2);
      return;
    }
    const total = peaks.min.length;
    const regionStart = clip!.offset;
    const regionEnd = Math.min(assetDur, clip!.offset + clipDurSec);
    const mid = h / 2;

    const drawRange = (from: number, to: number, color: string) => {
      const i0 = Math.floor((from / assetDur) * total);
      const i1 = Math.max(i0 + 1, Math.floor((to / assetDur) * total));
      ctx.fillStyle = color;
      for (let x = Math.max(0, Math.floor((from / assetDur) * width)); x < Math.min(width, (to / assetDur) * width); x++) {
        const idx = Math.floor(i0 + ((i1 - i0) * (x - (from / assetDur) * width)) / Math.max(1, ((to - from) / assetDur) * width));
        const lo = peaks.min[Math.min(total - 1, idx)] ?? 0;
        const hi = peaks.max[Math.min(total - 1, idx)] ?? 0;
        const y1 = mid - hi * mid * 0.9;
        const y2 = mid - lo * mid * 0.9;
        ctx.fillRect(x, y1, 1, Math.max(1, y2 - y1));
      }
    };
    drawRange(0, assetDur, 'rgba(120,140,165,0.32)');
    drawRange(regionStart, regionEnd, track?.color ?? '#4da3ff');

    // dim outside region
    ctx.fillStyle = palette.shade;
    ctx.fillRect(0, 0, (regionStart / assetDur) * width, h);
    ctx.fillRect((regionEnd / assetDur) * width, 0, width - (regionEnd / assetDur) * width, h);

    // fades
    const x1 = (regionStart / assetDur) * width;
    const x2 = (regionEnd / assetDur) * width;
    if (clip!.fadeIn > 0) {
      const fw = (clip!.fadeIn / Math.max(0.001, clipDurSec)) * (x2 - x1);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.moveTo(x1, h);
      ctx.lineTo(x1 + fw, 0);
      ctx.lineTo(x1, 0);
      ctx.closePath();
      ctx.fill();
    }
    if (clip!.fadeOut > 0) {
      const fw = (clip!.fadeOut / Math.max(0.001, clipDurSec)) * (x2 - x1);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.moveTo(x2, h);
      ctx.lineTo(x2 - fw, 0);
      ctx.lineTo(x2, 0);
      ctx.closePath();
      ctx.fill();
    }

    // region borders + handles
    ctx.fillStyle = palette.grid(0.75);
    ctx.fillRect(Math.round(x1), 0, 1, h);
    ctx.fillRect(Math.round(x2), 0, 1, h);
    ctx.fillStyle = 'rgba(77,163,255,0.9)';
    ctx.fillRect(Math.round(x1) - 2, h / 2 - 12, 5, 24);
    ctx.fillRect(Math.round(x2) - 2, h / 2 - 12, 5, 24);
    ctx.fillStyle = palette.grid(0.5);
    ctx.font = '9px ui-monospace, monospace';
    ctx.fillText(`IN ${clip!.offset.toFixed(2)}s`, Math.max(4, x1 + 6), h - 8);
    ctx.fillText('OUT', Math.max(4, x2 - 28), h - 8);
  }, [palette, clip, clipDurSec, width, assetDur, track?.color]);

  const playPreview = async () => {
    if (!clip || !buffer) {
      toast('音频资源缺失，无法试听', 'error');
      return;
    }
    const ctx = await engine.ensure(project);
    stopPreview(true);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = clip.gain;
    const pan = ctx.createStereoPanner();
    pan.pan.value = clip.pan;
    src.connect(gain).connect(pan);
    const dest = engine.graph?.trackInput(track?.id ?? '') ?? ctx.destination;
    pan.connect(dest);
    const dur = Math.max(0.05, clipDurSec);
    const offset = clamp(pausedAt > 0 ? pausedAt : clip.offset, 0, Math.max(0, buffer.duration - 0.01));
    src.loop = clip.loop;
    if (clip.loop) {
      src.loopStart = offset;
      src.loopEnd = buffer.duration;
    }
    const remaining = clip.loop ? undefined : Math.max(0.05, Math.min(dur, buffer.duration - offset));
    src.start(0, offset, remaining);
    src.onended = () => {
      if (startInfo.current.playing) {
        startInfo.current.playing = false;
        setPlaying(false);
        setPausedAt(0);
      }
    };
    sourceRef.current = src;
    gainRef.current = gain;
    startInfo.current = { ctxTime: ctx.currentTime, offset, duration: dur, playing: true };
    setPlaying(true);
  };

  const pausePreview = () => {
    const ctx = engine.ctx;
    if (!ctx || !startInfo.current.playing) {
      stopPreview();
      return;
    }
    const elapsed = ctx.currentTime - startInfo.current.ctxTime;
    const pos = startInfo.current.offset + elapsed;
    stopPreview(true);
    setPausedAt(pos);
  };

  const onCanvasPointerDown = (e: React.PointerEvent) => {
    if (!clip || !buffer) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const time = (x / width) * assetDur;
    const x1 = (clip.offset / assetDur) * width;
    const x2 = ((clip.offset + clipDurSec) / assetDur) * width;
    const nearStart = Math.abs(x - x1) < 8;
    const nearEnd = Math.abs(x - x2) < 8;

    if (!nearStart && !nearEnd) {
      setPausedAt(clamp(time, 0, assetDur));
      if (overlayRef.current) overlayRef.current.style.left = `${8 + x}px`;
      return;
    }

    e.preventDefault();
    beginGesture();
    const startX = e.clientX;
    const startOffset = clip.offset;
    const startStart = clip.start;
    const startLength = clip.length;
    const snapTimes = (sec: number) => Math.round(sec * 100) / 100;
    const move = (ev: PointerEvent) => {
      const deltaSec = ((ev.clientX - startX) / width) * assetDur;
      updateProject((p) => {
        for (const t of p.tracks) {
          const c = t.clips.find((z) => z.id === clip.id);
          if (!c || c.kind !== 'audio') continue;
          if (nearStart) {
            const newOffset = clamp(snapTimes(startOffset + deltaSec), 0, startOffset + startLength * spb - 0.05);
            const deltaBeats = (newOffset - startOffset) / spb;
            c.offset = newOffset;
            c.start = Math.max(0, startStart + deltaBeats);
            c.length = Math.max(0.25, startLength - deltaBeats);
          } else {
            const newLenSec = clamp(startLength * spb + deltaSec, 0.05, 3600);
            c.length = Math.max(0.25, newLenSec / spb);
            if (!c.loop) {
              c.length = Math.min(c.length, Math.max(0.25, (buffer.duration - c.offset) / spb));
            }
          }
        }
      }, { history: false });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      endGesture('裁剪音频片段');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const patch = (fn: (c: AudioClip) => void, coalesce?: string) => {
    if (!clip) return;
    updateProject((p) => {
      for (const t of p.tracks) {
        const c = t.clips.find((z) => z.id === clip.id);
        if (c && c.kind === 'audio') fn(c);
      }
    }, { coalesce });
  };

  if (!clip || !track) {
    return (
      <div className="audio-editor">
        <div className="empty-card" style={{ alignSelf: 'center', marginTop: 60 }}>
          <h3>音频编辑器</h3>
          <p>
            导入 WAV / MP3 等音频后，在时间轴双击音频片段即可打开这里，进行裁剪、淡入淡出、
            增益与声像调整。
          </p>
          <button className="btn primary" onClick={() => inputRef.current?.click()} disabled={importing}>
            <UploadIcon size={13} />
            导入音频
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="audio/*"
            multiple
            style={{ display: 'none' }}
            onChange={async (e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length) {
                setImporting(true);
                await importAudioFiles(files);
                setImporting(false);
              }
              e.target.value = '';
            }}
          />
        </div>
      </div>
    );
  }

  const meta = assets.find((a) => a.id === clip.assetId);
  const gainDb = gainToDb(clip.gain);

  return (
    <div className="audio-editor">
      <div className="ae-head">
        <span className="drum-title">音频编辑器</span>
        <select
          className="select-mini"
          value={clip.id}
          onChange={(e) => {
            const item = audioClips.find((a) => a.clip.id === e.target.value);
            if (item) {
              setUI({ selectedClipIds: [item.clip.id], selectedTrackId: item.track.id });
              stopPreview();
            }
          }}
          style={{ maxWidth: 240 }}
        >
          {audioClips.map(({ track: t, clip: c }) => (
            <option key={c.id} value={c.id}>
              {t.name} — {c.name}
            </option>
          ))}
        </select>
        <button
          className="btn small primary"
          onClick={() => (playing ? pausePreview() : playPreview())}
          disabled={!buffer}
        >
          {playing ? <PauseIcon size={11} /> : <PlayIcon size={11} />}
          {playing ? '暂停' : pausedAt > 0 ? '继续试听' : '试听片段'}
        </button>
        <button className="btn small" onClick={() => stopPreview()}>
          <StopIcon size={10} />
          停止
        </button>
        <button
          className="btn small"
          onClick={() => {
            const beat = engine.position();
            if (beat > clip.start && beat < clip.start + clip.length) splitClip(clip.id, beat);
            else toast('请先把播放头定位到片段内部再分割', 'error');
          }}
        >
          <ScissorsIcon size={11} />
          在播放头分割
        </button>
        <button className="btn small" onClick={() => duplicateClips([clip.id])}>
          <CopyIcon size={11} />
          复制片段
        </button>
        <div className="spacer" />
        <button className="btn small" onClick={() => inputRef.current?.click()}>
          <UploadIcon size={11} />
          导入音频
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="audio/*"
          multiple
          style={{ display: 'none' }}
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length) await importAudioFiles(files);
            e.target.value = '';
          }}
        />
      </div>

      <div className="ae-wave-wrap" ref={wrapRef}>
        <canvas ref={canvasRef} onPointerDown={onCanvasPointerDown} />
        <div
          ref={overlayRef}
          style={{
            position: 'absolute',
            top: 8,
            bottom: 8,
            left: 8,
            width: 1,
            background: '#ff5470',
            boxShadow: '0 0 6px rgba(255,84,112,0.8)',
            pointerEvents: 'none'
          }}
        />
        <div
          style={{
            position: 'absolute',
            right: 14,
            bottom: 12,
            fontSize: 9.5,
            color: 'var(--text-mute)',
            background: 'rgba(8,12,17,0.7)',
            padding: '2px 6px',
            borderRadius: 4
          }}
          className="mono"
        >
          拖动波形两侧白色手柄裁剪片段 · 点击波形定位试听位置
        </div>
      </div>

      <div className="ae-panel">
        <div className="ae-card">
          <h4>片段属性</h4>
          <ParamSlider
            label="增益"
            min={-60}
            max={12}
            step={0.5}
            unit="dB"
            value={Math.round(gainDb * 10) / 10}
            onChange={(v) => patch((c) => (c.gain = Math.pow(10, v / 20)), `ae-gain-${clip.id}`)}
          />
          <div className="param-row" style={{ marginTop: 2 }}>
            <div className="param-label">声像</div>
            <Knob
              value={clip.pan}
              onChange={(v) => patch((c) => (c.pan = v), `ae-pan-${clip.id}`)}
              size={28}
              title="声像"
            />
            <div className="param-value mono" style={{ width: 56 }}>
              {clip.pan === 0 ? 'C' : clip.pan < 0 ? `L${Math.round(-clip.pan * 100)}` : `R${Math.round(clip.pan * 100)}`}
            </div>
            <button
              className={`btn small ${clip.reverse ? 'primary' : ''}`}
              onClick={() => patch((c) => (c.reverse = !c.reverse))}
              title="反向播放（不会破坏原始音频）"
            >
              反向
            </button>
          </div>
          <ParamSlider
            label="淡入"
            min={0}
            max={Math.max(0.5, Math.min(10, clipDurSec))}
            step={0.01}
            unit="s"
            value={clip.fadeIn}
            onChange={(v) => patch((c) => (c.fadeIn = v), `ae-fi-${clip.id}`)}
          />
          <ParamSlider
            label="淡出"
            min={0}
            max={Math.max(0.5, Math.min(10, clipDurSec))}
            step={0.01}
            unit="s"
            value={clip.fadeOut}
            onChange={(v) => patch((c) => (c.fadeOut = v), `ae-fo-${clip.id}`)}
          />
          <div className="row" style={{ marginTop: 6 }}>
            <button
              className={`btn small ${clip.loop ? 'primary' : ''}`}
              onClick={() => patch((c) => (c.loop = !c.loop))}
            >
              循环片段
            </button>
            <button
              className={`btn small ${clip.muted ? 'primary' : ''}`}
              onClick={() => patch((c) => (c.muted = !c.muted))}
            >
              {clip.muted ? '已静音' : '静音'}
            </button>
          </div>
        </div>

        <div className="ae-card">
          <h4>剪辑范围</h4>
          <ParamSlider
            label="起点偏移"
            min={0}
            max={Math.max(0.1, Math.min(assetDur, 600))}
            step={0.01}
            unit="s"
            value={clip.offset}
            onChange={(v) => patch((c) => (c.offset = Math.min(v, assetDur - 0.05)), `ae-off-${clip.id}`)}
          />
          <ParamSlider
            label="片段长度"
            min={0.25}
            max={Math.max(1, 256)}
            step={0.25}
            unit="拍"
            value={clip.length}
            onChange={(v) => patch((c) => (c.length = v), `ae-len-${clip.id}`)}
          />
          <ParamSlider
            label="起始位置"
            min={0}
            max={Math.max(4, project.lengthBars * barLengthBeats(project.timeSigNum, project.timeSigDen))}
            step={0.25}
            unit="拍"
            value={clip.start}
            onChange={(v) => patch((c) => (c.start = v), `ae-start-${clip.id}`)}
          />
          <div className="kv">
            <span>片段时长</span>
            <b className="mono">{clipDurSec.toFixed(3)} s</b>
          </div>
          <div className="kv">
            <span>换算速度</span>
            <b className="mono">{project.bpm} BPM（不拉伸）</b>
          </div>
        </div>

        <div className="ae-card">
          <h4>文件信息</h4>
          <div className="kv">
            <span>文件</span>
            <b style={{ maxWidth: 170, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {meta?.name ?? clip.assetId}
            </b>
          </div>
          <div className="kv">
            <span>总时长</span>
            <b className="mono">{formatTime(assetDur)}</b>
          </div>
          <div className="kv">
            <span>采样率</span>
            <b className="mono">{buffer ? `${buffer.sampleRate} Hz` : '—'}</b>
          </div>
          <div className="kv">
            <span>声道</span>
            <b className="mono">{buffer ? `${buffer.numberOfChannels}` : '—'}</b>
          </div>
          <div className="kv">
            <span>文件大小</span>
            <b className="mono">{meta ? `${(meta.size / 1024 / 1024).toFixed(2)} MB` : '—'}</b>
          </div>
          <div className="kv">
            <span>所在轨道</span>
            <b>{track.name}</b>
          </div>
          <div className="note-box" style={{ marginTop: 6, fontSize: 10 }}>
            变速、变调与高质量时间拉伸尚未实现。当前采用非破坏性裁剪，原始音频始终保留；
            后续可接入 Rubber Band / SoundTouch 等工作流。
          </div>
        </div>
      </div>
    </div>
  );
}
