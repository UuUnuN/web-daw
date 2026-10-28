import { useEffect, useMemo, useRef, useState } from 'react';
import { useDAW } from '../state/store';
import { engine } from '../audio/engine';
import { DRUM_LANES, INSTRUMENTS } from '../audio/instruments';
import { DRUM_PRESETS, createDrumClipFromPreset, makeMidiClip, patternToNotes } from '../state/factory';
import type { MidiClip, Note, Track } from '../types';
import { clamp, uid } from '../utils/misc';
import { barLengthBeats } from '../utils/music';
import { CopyIcon, PlayIcon, PlusIcon, TrashIcon } from './icons';

export function DrumMachine() {
  const project = useDAW((s) => s.project);
  const ui = useDAW((s) => s.ui);
  const setUI = useDAW((s) => s.setUI);
  const updateProject = useDAW((s) => s.updateProject);
  const addClip = useDAW((s) => s.addClip);
  const addTrack = useDAW((s) => s.addTrack);
  const toast = useDAW((s) => s.toast);
  const [steps, setSteps] = useState(16);
  const [velocity, setVelocity] = useState(100);
  const [trackId, setTrackId] = useState<string | null>(null);
  const [clipId, setClipId] = useState<string | null>(null);
  const [playingStep, setPlayingStep] = useState(-1);
  const gridRef = useRef<HTMLDivElement>(null);
  const barLen = barLengthBeats(project.timeSigNum, project.timeSigDen);
  const stepBeats = barLen / 16;

  const drumTracks = useMemo(() => project.tracks.filter((t) => t.type === 'drum'), [project.tracks]);
  const track = useMemo<Track | null>(() => {
    const byId = drumTracks.find((t) => t.id === trackId);
    if (byId) return byId;
    const selected = drumTracks.find((t) => t.id === ui.selectedTrackId);
    return selected ?? drumTracks[0] ?? null;
  }, [drumTracks, trackId, ui.selectedTrackId]);

  const midiClips = useMemo(
    () => (track ? track.clips.filter((c): c is MidiClip => c.kind === 'midi') : []),
    [track]
  );
  const clip = useMemo<MidiClip | null>(() => {
    const found = midiClips.find((c) => c.id === clipId);
    if (found) return found;
    const editing = midiClips.find((c) => c.id === ui.editingClipId);
    return editing ?? midiClips[0] ?? null;
  }, [midiClips, clipId, ui.editingClipId]);

  useEffect(() => {
    if (track && track.id !== trackId) setTrackId(track.id);
  }, [track, trackId]);

  useEffect(() => {
    if (clip && clip.id !== clipId) setClipId(clip.id);
  }, [clip, clipId]);

  /* step highlight */
  useEffect(() => {
    let raf = 0;
    let last = -2;
    const loop = () => {
      if (clip) {
        const beat = engine.position();
        const rel = beat - clip.start + clip.offset;
        if (rel >= 0 && rel < clip.length) {
          const step = Math.floor(rel / stepBeats);
          if (step !== last && step < steps) {
            last = step;
            setPlayingStep(step);
          }
        } else if (last !== -1) {
          last = -1;
          setPlayingStep(-1);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [clip, steps, stepBeats]);

  const noteAt = (pitch: number, step: number): Note | undefined => {
    if (!clip) return undefined;
    const target = step * stepBeats;
    return clip.notes.find(
      (n) => n.pitch === pitch && Math.abs(n.start - clip.offset - target) < 0.02
    );
  };

  const toggleStep = (pitch: number, step: number, shift: boolean) => {
    if (!clip || !track) return;
    const existing = noteAt(pitch, step);
    if (existing) {
      updateProject((p) => {
        for (const t of p.tracks) {
          const c = t.clips.find((x) => x.id === clip.id);
          if (c && c.kind === 'midi') {
            if (shift) {
              const note = c.notes.find((n) => n.id === existing.id);
              if (note) {
                note.velocity = note.velocity >= 127 ? 90 : note.velocity >= 90 ? 60 : note.velocity >= 60 ? 30 : 127;
              }
            } else {
              c.notes = c.notes.filter((n) => n.id !== existing.id);
            }
          }
        }
      });
    } else {
      const note: Note = {
        id: uid('note'),
        pitch,
        start: clip.offset + step * stepBeats,
        length: stepBeats * 0.96,
        velocity
      };
      updateProject((p) => {
        for (const t of p.tracks) {
          const c = t.clips.find((x) => x.id === clip.id);
          if (c && c.kind === 'midi') {
            c.notes.push(note);
            c.length = Math.max(c.length, step * stepBeats + stepBeats);
          }
        }
      });
      engine.audition(track.instrument, track.instrumentParams, pitch, velocity / 127, 0.35);
    }
  };

  const clearPattern = () => {
    if (!clip) return;
    updateProject((p) => {
      for (const t of p.tracks) {
        const c = t.clips.find((x) => x.id === clip.id);
        if (c && c.kind === 'midi') c.notes = [];
      }
    });
    toast('鼓组 Pattern 已清空');
  };

  const createPattern = () => {
    if (!track) return;
    const start = Math.max(0, Math.round(engine.position() / barLen) * barLen);
    const clipNew = makeMidiClip('Drum Pattern', start, steps * stepBeats, []);
    addClip(track.id, clipNew);
    setClipId(clipNew.id);
    setUI({ selectedTrackId: track.id });
    toast('已创建新的鼓组 Pattern', 'success');
  };

  const copyToTimeline = () => {
    if (!track || !clip) return;
    const start = Math.max(0, Math.round(engine.position() / barLen) * barLen);
    const copy: MidiClip = {
      ...clip,
      id: uid('clip'),
      start,
      offset: 0,
      notes: clip.notes.map((n) => ({ ...n, id: uid('note') }))
    };
    addClip(track.id, copy);
    toast(`Pattern 已写入编曲时间轴（第 ${Math.round(start / barLen) + 1} 小节）`, 'success');
  };

  const duplicateBar = () => {
    if (!clip) return;
    if (steps <= 16) {
      toast('当前为 16 步 Pattern，请先切换到 32 步再复制首小节', 'error');
      return;
    }
    updateProject((p) => {
      for (const t of p.tracks) {
        const c = t.clips.find((x) => x.id === clip.id);
        if (!c || c.kind !== 'midi') continue;
        const first = c.notes.filter((n) => n.start - c.offset < barLen && n.start - c.offset >= 0);
        const shift = barLen;
        for (const n of first) {
          c.notes.push({ ...n, id: uid('note'), start: n.start + shift });
        }
      }
    });
    toast('已复制首小节到第二小节');
  };

  const applyPreset = (presetId: string) => {
    if (!clip) return;
    const preset = DRUM_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const bars = steps > 16 ? 2 : 1;
    const notes = patternToNotes(preset, bars, barLen);
    updateProject((p) => {
      for (const t of p.tracks) {
        const c = t.clips.find((x) => x.id === clip.id);
        if (c && c.kind === 'midi') {
          c.notes = notes;
          c.length = Math.max(c.length, bars * barLen);
        }
      }
    });
    toast(`已载入节奏型「${preset.name}」`);
  };

  const preview = () => {
    if (!clip) return;
    updateProject((p) => {
      p.loop.enabled = true;
      p.loop.start = clip.start;
      p.loop.end = clip.start + Math.min(clip.length, steps * stepBeats);
    });
    engine.seek(clip.start);
    engine.play(clip.start);
  };

  if (drumTracks.length === 0) {
    return (
      <div className="drums">
        <div className="empty-card" style={{ alignSelf: 'center', marginTop: 60 }}>
          <h3>还没有鼓组轨道</h3>
          <p>创建一个鼓组轨即可使用 16 / 32 步进音序器，鼓点会与工程 BPM 和播放头同步。</p>
          <button
            className="btn primary"
            onClick={() => {
              const id = addTrack('drum', { name: '鼓组', instrument: 'drums' });
              const clipNew = createDrumClipFromPreset(DRUM_PRESETS[0], 0, 1, barLen);
              addClip(id, clipNew);
              setTrackId(id);
              setClipId(clipNew.id);
            }}
          >
            <PlusIcon size={13} />
            创建鼓组轨
          </button>
        </div>
      </div>
    );
  }

  const stepCount = steps;
  const clipOffset = clip?.offset ?? 0;

  return (
    <div className="drums">
      <div className="drum-head">
        <span className="drum-title">鼓机</span>
        <select
          className="select-mini"
          value={track?.id ?? ''}
          onChange={(e) => {
            setTrackId(e.target.value);
            setClipId(null);
            setUI({ selectedTrackId: e.target.value });
          }}
          title="鼓组轨道"
        >
          {drumTracks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          className="select-mini"
          value={clip?.id ?? ''}
          onChange={(e) => setClipId(e.target.value)}
          title="Pattern 片段"
        >
          {midiClips.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · 第 {Math.round(c.start / barLen) + 1} 小节
            </option>
          ))}
        </select>
        <button className="btn small" onClick={createPattern}>
          <PlusIcon size={11} />
          新建 Pattern
        </button>
        <div className="toolbar-sep" />
        <span className="toolbar-label">步数</span>
        <select
          className="select-mini"
          value={steps}
          onChange={(e) => setSteps(Number(e.target.value))}
        >
          <option value={16}>16 步 / 1 小节</option>
          <option value={32}>32 步 / 2 小节</option>
        </select>
        <span className="toolbar-label">音色</span>
        <select
          className="select-mini"
          value={Math.round(track?.instrumentParams.kit ?? 1)}
          onChange={(e) =>
            updateProject((p) => {
              const t = p.tracks.find((x) => x.id === track?.id);
              if (t) t.instrumentParams.kit = Number(e.target.value);
            })
          }
        >
          <option value={0}>808</option>
          <option value={1}>909</option>
          <option value={2}>Acoustic</option>
        </select>
        <span className="velocity-pill">
          力度
          <input
            type="range"
            min={1}
            max={127}
            value={velocity}
            onChange={(e) => setVelocity(Number(e.target.value))}
            style={{ width: 64 }}
          />
          <span className="mono">{velocity}</span>
        </span>
        <div className="spacer" />
        <button className="btn small primary" onClick={preview} disabled={!clip}>
          <PlayIcon size={11} />
          循环预览
        </button>
        <button className="btn small" onClick={copyToTimeline} disabled={!clip}>
          <CopyIcon size={11} />
          写入时间轴
        </button>
        <button className="btn small" onClick={duplicateBar} disabled={!clip}>
          复制首小节
        </button>
        <select
          className="select-mini"
          value=""
          onChange={(e) => {
            applyPreset(e.target.value);
            e.target.value = '';
          }}
          title="载入内置节奏型"
        >
          <option value="">载入节奏型…</option>
          {DRUM_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button className="btn small danger" onClick={clearPattern} disabled={!clip}>
          <TrashIcon size={11} />
          清空
        </button>
      </div>

      {!clip ? (
        <div className="empty-card" style={{ alignSelf: 'center', marginTop: 30 }}>
          <h3>该鼓组轨还没有 Pattern</h3>
          <p>创建一个小节 Pattern 后即可点击网格编排鼓点。</p>
          <button className="btn primary" onClick={createPattern}>
            创建 Pattern
          </button>
        </div>
      ) : (
        <>
          <div className="drum-grid-wrap" ref={gridRef}>
            <div className="drum-step-index">
              {Array.from({ length: stepCount }).map((_, i) => (
                <div className="step-num mono" key={i}>
                  {i % 4 === 0 ? i / 4 + 1 : '·'}
                </div>
              ))}
            </div>
            <div className="drum-grid">
              {DRUM_LANES.map((lane) => (
                <div className="drum-lane" key={lane.key}>
                  <div className="drum-lane-label">
                    <span className="lane-dot" style={{ background: lane.color }} />
                    {lane.label}
                  </div>
                  {Array.from({ length: stepCount }).map((_, step) => {
                    const note = noteAt(lane.pitch, step);
                    const on = !!note;
                    const alpha = on ? 0.4 + (note!.velocity / 127) * 0.6 : 1;
                    return (
                      <button
                        key={step}
                        className={`drum-step ${on ? 'on' : ''} ${
                          playingStep === step ? 'playing' : ''
                        }`}
                        style={
                          {
                            ['--step-color' as string]: lane.color,
                            opacity: on ? alpha : 1
                          } as React.CSSProperties
                        }
                        onClick={(e) => toggleStep(lane.pitch, step, e.shiftKey)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          if (note) {
                            updateProject((p) => {
                              for (const t of p.tracks) {
                                const c = t.clips.find((x) => x.id === clip.id);
                                if (c && c.kind === 'midi') {
                                  c.notes = c.notes.filter((n) => n.id !== note.id);
                                }
                              }
                            });
                          }
                        }}
                        title={
                          on
                            ? `力度 ${note!.velocity} · 单击删除 · Shift+单击切换力度 · 右键删除`
                            : `单击添加 ${lane.label}（力度 ${velocity}）`
                        }
                      >
                        <span
                          style={{
                            position: 'absolute',
                            left: 4,
                            right: 4,
                            bottom: 3,
                            height: 2,
                            borderRadius: 2,
                            background: on ? 'rgba(0,0,0,0.45)' : 'transparent',
                            transform: `scaleX(${on ? note!.velocity / 127 : 0})`,
                            transformOrigin: 'left'
                          }}
                        />
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="drum-hint">
            步进网格与时间轴片段双向同步：这里添加的每个鼓点都会成为 MIDI 音符，按 BPM 精确调度。
            <br />
            Shift+单击已有鼓点可循环切换力度（127 / 90 / 60 / 30），右键删除；使用「写入时间轴」把当前
            Pattern 复制到播放头位置。
          </div>
          <div className="ae-panel" style={{ marginTop: 6 }}>
            <div className="ae-card">
              <h4>当前 Pattern</h4>
              <div className="kv">
                <span>起始位置</span>
                <b className="mono">
                  第 {Math.round(clip.start / barLen) + 1} 小节 · {clip.start.toFixed(2)} 拍
                </b>
              </div>
              <div className="kv">
                <span>长度</span>
                <b className="mono">{clip.length.toFixed(2)} 拍</b>
              </div>
              <div className="kv">
                <span>鼓点数量</span>
                <b className="mono">{clip.notes.length}</b>
              </div>
              <div className="kv">
                <span>偏移</span>
                <b className="mono">{clipOffset.toFixed(2)} 拍</b>
              </div>
            </div>
            <div className="ae-card">
              <h4>鼓组说明</h4>
              <div style={{ fontSize: 10.5, color: 'var(--text-mute)', lineHeight: 1.8 }}>
                内置音色为程序化合成鼓组（{INSTRUMENTS.drums.name}），无需下载采样。每个鼓点对应
                MIDI 音高：Kick 36、Snare 38、Clap 39、Hi-Hat 42、Open Hat 46、Tom 45、Rim 37、Perc 43。
                修改 BPM 后鼓点会自动按新速度精确重排，不会产生漂移。
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
