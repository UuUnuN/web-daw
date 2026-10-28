import { useMemo, useRef, useState } from 'react';
import { useDAW } from '../state/store';
import { DRUM_PRESETS, createDrumClipFromPreset, makeAudioClip, makeEffect } from '../state/factory';
import { INSTRUMENT_LIST, INSTRUMENTS } from '../audio/instruments';
import { EFFECT_LIST } from '../audio/effects';
import { engine } from '../audio/engine';
import { barLengthBeats, formatTime } from '../utils/music';
import { uid } from '../utils/misc';
import {
  AudioIcon,
  ChevronLeft,
  ChevronRight,
  ClockIcon,
  DownloadIcon,
  DrumIcon,
  MusicIcon,
  PianoIcon,
  PlusIcon,
  SearchIcon,
  SlidersIcon,
  StarIcon,
  UploadIcon
} from './icons';
import type { EffectType, TrackType } from '../types';

type Tab = 'audio' | 'midi' | 'drums' | 'instruments' | 'effects' | 'favorites' | 'recent';

const TABS: { id: Tab; label: string }[] = [
  { id: 'audio', label: '音频' },
  { id: 'midi', label: 'MIDI' },
  { id: 'drums', label: '鼓组' },
  { id: 'instruments', label: '乐器' },
  { id: 'effects', label: '效果' },
  { id: 'favorites', label: '收藏' },
  { id: 'recent', label: '最近' }
];

interface Favorite {
  id: string;
  label: string;
  kind: string;
}

function loadFavorites(): Favorite[] {
  try {
    return JSON.parse(localStorage.getItem('webdaw.favorites') ?? '[]') as Favorite[];
  } catch {
    return [];
  }
}

function loadRecent(): { label: string; at: number }[] {
  try {
    return JSON.parse(localStorage.getItem('webdaw.recent') ?? '[]') as { label: string; at: number }[];
  } catch {
    return [];
  }
}

export function BrowserPanel() {
  const ui = useDAW((s) => s.ui);
  const setUI = useDAW((s) => s.setUI);
  const project = useDAW((s) => s.project);
  const assets = useDAW((s) => s.assets);
  const addTrack = useDAW((s) => s.addTrack);
  const addClip = useDAW((s) => s.addClip);
  const updateProject = useDAW((s) => s.updateProject);
  const importAudioFiles = useDAW((s) => s.importAudioFiles);
  const importMidiFiles = useDAW((s) => s.importMidiFiles);
  const toast = useDAW((s) => s.toast);
  const [query, setQuery] = useState('');
  const [favorites, setFavorites] = useState<Favorite[]>(loadFavorites);
  const [recent, setRecent] = useState(loadRecent);
  const audioInput = useRef<HTMLInputElement>(null);
  const midiInput = useRef<HTMLInputElement>(null);

  const selectedTrack = project.tracks.find((t) => t.id === ui.selectedTrackId) ?? null;

  const pushRecent = (label: string) => {
    const next = [{ label, at: Date.now() }, ...recent.filter((r) => r.label !== label)].slice(0, 14);
    setRecent(next);
    localStorage.setItem('webdaw.recent', JSON.stringify(next));
  };

  const toggleFavorite = (id: string, label: string, kind: string) => {
    const exists = favorites.find((f) => f.id === id && f.kind === kind);
    const next = exists
      ? favorites.filter((f) => !(f.id === id && f.kind === kind))
      : [...favorites, { id, label, kind }].slice(0, 60);
    setFavorites(next);
    localStorage.setItem('webdaw.favorites', JSON.stringify(next));
  };

  const isFav = (id: string, kind: string) => favorites.some((f) => f.id === id && f.kind === kind);

  const startDrag = (e: React.DragEvent, payload: Record<string, string>, label: string) => {
    e.dataTransfer.setData('application/x-webdaw', JSON.stringify(payload));
    e.dataTransfer.setData('text/plain', label);
    e.dataTransfer.effectAllowed = 'copy';
    pushRecent(label);
  };

  const addInstrumentTrack = (instrument: string) => {
    const def = INSTRUMENTS[instrument];
    addTrack('instrument', { instrument, name: def?.name ?? '乐器' });
    pushRecent(def?.name ?? instrument);
    engine.audition(instrument, def?.presets[0]?.params ?? {}, 60, 0.7, 0.8);
    toast(`已创建「${def?.name ?? instrument}」乐器轨`, 'success');
  };

  const addDrumTrack = (presetId: string) => {
    const preset = DRUM_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const trackId = addTrack('drum', { name: preset.name, instrument: 'drums' });
    addClip(trackId, createDrumClipFromPreset(preset, 0, 1, barLengthBeats(project.timeSigNum, project.timeSigDen)));
    pushRecent(preset.name);
    toast(`已创建鼓组轨「${preset.name}」`, 'success');
  };

  const insertEffect = (type: EffectType) => {
    if (!selectedTrack) {
      updateProject((p) => {
        p.master.effects.push(makeEffect(type));
      });
      setUI({ showEffects: true, effectsTrackId: null, view: 'mixer' });
      toast(`已将「${EFFECT_LIST.find((e) => e.type === type)?.name}」添加到主输出`);
      return;
    }
    updateProject((p) => {
      const t = p.tracks.find((x) => x.id === selectedTrack.id);
      if (t && t.effects.length < 8) t.effects.push(makeEffect(type));
    });
    setUI({ showEffects: true, effectsTrackId: selectedTrack.id, view: 'mixer' });
    toast(`已将「${EFFECT_LIST.find((e) => e.type === type)?.name}」添加到 ${selectedTrack.name}`);
  };

  const filteredAssets = useMemo(
    () => assets.filter((a) => a.name.toLowerCase().includes(query.toLowerCase())),
    [assets, query]
  );
  const midiClips = useMemo(
    () =>
      project.tracks.flatMap((t) =>
        t.clips
          .filter((c) => c.kind === 'midi')
          .map((c) => ({ track: t, clip: c as Extract<typeof c, { kind: 'midi' }> }))
      ),
    [project]
  );
  const filteredMidi = midiClips.filter((m) => m.clip.name.toLowerCase().includes(query.toLowerCase()));
  const filteredInstruments = INSTRUMENT_LIST.filter(
    (i) =>
      (i.name + i.category + i.description).toLowerCase().includes(query.toLowerCase())
  );
  const filteredDrums = DRUM_PRESETS.filter((p) => (p.name + p.description).includes(query));
  const filteredEffects = EFFECT_LIST.filter((e) =>
    (e.name + e.short + e.category).toLowerCase().includes(query.toLowerCase())
  );

  if (!ui.browserOpen) {
    return (
      <aside className="browser" style={{ width: 34 }}>
        <button
          className="icon-btn"
          style={{ margin: 4 }}
          title="展开资源浏览器"
          onClick={() => setUI({ browserOpen: true })}
        >
          <ChevronRight />
        </button>
      </aside>
    );
  }

  const resizeStart = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = ui.browserWidth;
    const move = (ev: PointerEvent) => {
      const w = Math.max(210, Math.min(430, startW + ev.clientX - startX));
      setUI({ browserWidth: w });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const star = (id: string, label: string, kind: string) => (
    <button
      className={`fav-btn ${isFav(id, kind) ? 'on' : ''}`}
      title={isFav(id, kind) ? '取消收藏' : '收藏'}
      onClick={(e) => {
        e.stopPropagation();
        toggleFavorite(id, label, kind);
      }}
    >
      <StarIcon size={12} />
    </button>
  );

  return (
    <aside className="browser" style={{ width: ui.browserWidth }}>
      <div className="browser-resizer" onPointerDown={resizeStart} />
      <div className="browser-header">
        <span className="browser-title">资源浏览器</span>
        <button
          className="icon-btn"
          title="折叠面板"
          onClick={() => setUI({ browserOpen: false })}
        >
          <ChevronLeft size={14} />
        </button>
      </div>
      <div className="browser-search">
        <div className="search-box">
          <SearchIcon size={13} />
          <input
            placeholder="搜索资源…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>
      <div className="browser-tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`b-tab ${ui.browserTab === t.id ? 'active' : ''}`}
            onClick={() => setUI({ browserTab: t.id })}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="browser-list">
        {ui.browserTab === 'audio' && (
          <>
            <div className="browser-section">工程音频资源</div>
            {filteredAssets.length === 0 && (
              <div className="browser-empty">
                还没有音频资源。
                <br />
                点击下方「导入音频」添加 WAV / MP3 文件，
                <br />
                或将文件直接拖入编曲时间轴。
              </div>
            )}
            {filteredAssets.map((a) => (
              <div
                key={a.id}
                className="res-item"
                draggable
                onDragStart={(e) => startDrag(e, { type: 'audio', id: a.id }, a.name)}
                onDoubleClick={() => {
                  const trackId = addTrack('audio', { name: '音频轨' });
                  const bpm = project.bpm;
                  addClip(trackId, {
                    id: `clip_${a.id}`,
                    kind: 'audio',
                    name: a.name,
                    start: engine.position(),
                    length: Math.max(0.25, (a.duration * bpm) / 60),
                    offset: 0,
                    loop: false,
                    muted: false,
                    assetId: a.id,
                    gain: 1,
                    pan: 0,
                    fadeIn: 0.005,
                    fadeOut: 0.01,
                    reverse: false
                  });
                }}
                title="拖到时间轴或双击插入播放头位置"
              >
                <div className="res-icon">
                  <AudioIcon size={14} />
                </div>
                <div className="res-meta">
                  <div className="res-name">{a.name}</div>
                  <div className="res-sub">
                    {formatTime(a.duration)} · {a.sampleRate / 1000}kHz · {a.channels}ch
                  </div>
                </div>
                {star(a.id, a.name, 'audio')}
              </div>
            ))}
            <div className="browser-section">提示</div>
            <div className="browser-empty" style={{ padding: '4px 8px', textAlign: 'left' }}>
              音频片段速度不会随 BPM 拉伸，改变 BPM 只影响其位置与小节网格。
            </div>
          </>
        )}

        {ui.browserTab === 'midi' && (
          <>
            <div className="browser-section">工程中的 MIDI 片段</div>
            {filteredMidi.length === 0 && (
              <div className="browser-empty">
                没有 MIDI 片段。
                <br />
                创建乐器轨后双击轨道空白处，或点击工具栏「+ MIDI 片段」。
              </div>
            )}
            {filteredMidi.map(({ track, clip }) => (
              <div
                key={clip.id}
                className="res-item"
                draggable
                onDragStart={(e) =>
                  startDrag(e, { type: 'midi-clip', id: clip.id, trackId: track.id }, clip.name)
                }
                onClick={() => {
                  setUI({
                    view: 'piano',
                    editingClipId: clip.id,
                    selectedClipIds: [clip.id],
                    selectedTrackId: track.id
                  });
                }}
                title="点击打开钢琴卷帘 · 可拖动到其他乐器轨"
              >
                <div className="res-icon">
                  <MusicIcon size={14} />
                </div>
                <div className="res-meta">
                  <div className="res-name">{clip.name}</div>
                  <div className="res-sub">
                    {track.name} · {clip.notes.length} 音符 · {clip.length.toFixed(0)} 拍
                  </div>
                </div>
                {star(clip.id, clip.name, 'midi')}
              </div>
            ))}
            <div className="browser-footer" style={{ borderTop: 'none', padding: '8px 0' }}>
              <button className="btn small" onClick={() => midiInput.current?.click()}>
                <UploadIcon size={12} />
                导入 MIDI 文件
              </button>
            </div>
          </>
        )}

        {ui.browserTab === 'drums' && (
          <>
            <div className="browser-section">鼓组节奏型</div>
            {filteredDrums.map((p) => (
              <div
                key={p.id}
                className="res-item"
                draggable
                onDragStart={(e) => startDrag(e, { type: 'drum-preset', id: p.id }, p.name)}
                onDoubleClick={() => addDrumTrack(p.id)}
                title="拖到时间轴创建鼓组片段，或双击创建鼓组轨"
              >
                <div className="res-icon drum">
                  <DrumIcon size={14} />
                </div>
                <div className="res-meta">
                  <div className="res-name">{p.name}</div>
                  <div className="res-sub">{p.description}</div>
                </div>
                {star(p.id, p.name, 'drum')}
              </div>
            ))}
            <div className="browser-section">内置鼓组音色</div>
            {[
              { kit: 0, name: '808 Kit' },
              { kit: 1, name: '909 Kit' },
              { kit: 2, name: 'Acoustic Kit' }
            ].map((k) => (
              <div
                key={k.name}
                className="res-item"
                draggable
                onDragStart={(e) =>
                  startDrag(e, { type: 'drum-kit', id: String(k.kit) }, k.name)
                }
                onDoubleClick={() => {
                  const id = addTrack('drum', { name: k.name, instrument: 'drums' });
                  updateProject((p) => {
                    const t = p.tracks.find((x) => x.id === id);
                    if (t) t.instrumentParams.kit = k.kit;
                  });
                  toast(`已创建 ${k.name} 鼓组轨`, 'success');
                }}
              >
                <div className="res-icon drum">
                  <SlidersIcon size={14} />
                </div>
                <div className="res-meta">
                  <div className="res-name">{k.name}</div>
                  <div className="res-sub">合成鼓组音色</div>
                </div>
                {star(k.name, k.name, 'kit')}
              </div>
            ))}
          </>
        )}

        {ui.browserTab === 'instruments' && (
          <>
            <div className="browser-section">内置乐器（点击试听，拖到时间轴创建轨道）</div>
            {filteredInstruments.map((inst) => (
              <div
                key={inst.id}
                className="res-item"
                draggable
                onDragStart={(e) => startDrag(e, { type: 'instrument', id: inst.id }, inst.name)}
                onClick={() =>
                  engine.audition(
                    inst.id,
                    inst.presets[0]?.params ?? {},
                    60,
                    0.8,
                    0.7
                  )
                }
                onDoubleClick={() => addInstrumentTrack(inst.id)}
                title="单击试听 · 双击创建轨道 · 可拖到时间轴"
              >
                <div className="res-icon inst">
                  {inst.category === '合成器' || inst.category === '电子' ? (
                    <SlidersIcon size={14} />
                  ) : (
                    <PianoIcon size={14} />
                  )}
                </div>
                <div className="res-meta">
                  <div className="res-name">{inst.name}</div>
                  <div className="res-sub">
                    {inst.category} · {inst.description}
                  </div>
                </div>
                {star(inst.id, inst.name, 'instrument')}
              </div>
            ))}
          </>
        )}

        {ui.browserTab === 'effects' && (
          <>
            <div className="browser-section">
              效果器（点击添加到{selectedTrack ? `「${selectedTrack.name}」` : '主输出'}）
            </div>
            {filteredEffects.map((fx) => (
              <div
                key={fx.type}
                className="res-item"
                onClick={() => insertEffect(fx.type)}
                title={`${fx.description}\n点击添加到 ${selectedTrack?.name ?? '主输出'}`}
              >
                <div className="res-icon fx">
                  <SlidersIcon size={14} />
                </div>
                <div className="res-meta">
                  <div className="res-name">{fx.name}</div>
                  <div className="res-sub">
                    {fx.category} · {fx.description}
                  </div>
                </div>
                {star(fx.type, fx.name, 'effect')}
              </div>
            ))}
            <div className="browser-empty" style={{ textAlign: 'left', paddingTop: 4 }}>
              效果器将插入所选轨道的效果链，可在混音台中调整顺序、参数与预设。
            </div>
          </>
        )}

        {ui.browserTab === 'favorites' && (
          <>
            <div className="browser-section">收藏资源</div>
            {favorites.length === 0 && (
              <div className="browser-empty">
                点击资源右侧的星标即可收藏。
                <br />
                收藏内容保存在本机浏览器中。
              </div>
            )}
            {favorites
              .filter((f) => f.label.toLowerCase().includes(query.toLowerCase()))
              .map((f) => (
                <div
                  key={`${f.kind}-${f.id}`}
                  className="res-item"
                  onClick={() => {
                    if (f.kind === 'instrument') addInstrumentTrack(f.id);
                    else if (f.kind === 'drum') addDrumTrack(f.id);
                    else if (f.kind === 'effect') insertEffect(f.id as EffectType);
                    else if (f.kind === 'midi') setUI({ view: 'piano', editingClipId: f.id });
                  }}
                  onDoubleClick={() => toggleFavorite(f.id, f.label, f.kind)}
                  title="点击打开 · 双击取消收藏"
                >
                  <div className="res-icon">
                    <StarIcon size={13} />
                  </div>
                  <div className="res-meta">
                    <div className="res-name">{f.label}</div>
                    <div className="res-sub">{f.kind}</div>
                  </div>
                </div>
              ))}
          </>
        )}

        {ui.browserTab === 'recent' && (
          <>
            <div className="browser-section">最近使用</div>
            {recent.length === 0 && <div className="browser-empty">最近使用的资源会显示在这里。</div>}
            {recent
              .filter((r) => r.label.includes(query))
              .map((r) => (
                <div key={r.label + r.at} className="res-item" onClick={() => pushRecent(r.label)}>
                  <div className="res-icon time">
                    <ClockIcon size={13} />
                  </div>
                  <div className="res-meta">
                    <div className="res-name">{r.label}</div>
                    <div className="res-sub">{new Date(r.at).toLocaleString('zh-CN')}</div>
                  </div>
                </div>
              ))}
          </>
        )}
      </div>

      <div className="browser-footer">
        <button className="btn small" style={{ flex: 1 }} onClick={() => audioInput.current?.click()}>
          <PlusIcon size={12} />
          导入音频
        </button>
        <button className="btn small" style={{ flex: 1 }} onClick={() => midiInput.current?.click()}>
          <MusicIcon size={12} />
          导入 MIDI
        </button>
      </div>

      <input
        ref={audioInput}
        type="file"
        accept="audio/*,.wav,.mp3,.ogg,.m4a,.flac,.webm"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) {
            files.forEach((f) => pushRecent(f.name));
            importAudioFiles(files);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={midiInput}
        type="file"
        accept=".mid,.midi,audio/midi"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) importMidiFiles(files);
          e.target.value = '';
        }}
      />
    </aside>
  );
}
