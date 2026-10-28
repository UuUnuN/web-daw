import { useEffect, useMemo, useState } from 'react';
import { useDAW } from '../state/store';
import { engine } from '../audio/engine';
import { DRUM_LANES, INSTRUMENTS, instrumentDefaultParams } from '../audio/instruments';
import type { Track } from '../types';
import { noteName } from '../utils/music';
import { useComputerKeyboard } from '../hooks/useVirtualKeyboard';
import { liveNote } from '../midi/live';
import { midiManager } from '../midi/devices';
import { ParamSlider } from './ui';
import { KeyboardIcon, MidiIcon, PianoIcon, SaveIcon, SlidersIcon } from './icons';

interface UserPreset {
  instrument: string;
  name: string;
  params: Record<string, number>;
}

function loadUserPresets(): UserPreset[] {
  try {
    return JSON.parse(localStorage.getItem('webdaw.userPresets') ?? '[]') as UserPreset[];
  } catch {
    return [];
  }
}

const WHITE_OFFSETS = [0, 2, 4, 5, 7, 9, 11];
const BLACK_AFTER = [1, 3, 6, 8, 10];

export function InstrumentPanel() {
  const project = useDAW((s) => s.project);
  const ui = useDAW((s) => s.ui);
  const setUI = useDAW((s) => s.setUI);
  const updateProject = useDAW((s) => s.updateProject);
  const addTrack = useDAW((s) => s.addTrack);
  const toast = useDAW((s) => s.toast);
  const [octave, setOctave] = useState(4);
  const [mousePressed, setMousePressed] = useState<number | null>(null);
  const [userPresets, setUserPresets] = useState<UserPreset[]>(loadUserPresets);
  const [midiRev, setMidiRev] = useState(0);

  const candidates = project.tracks.filter((t) => t.type !== 'audio');
  const track: Track | null =
    candidates.find((t) => t.id === ui.selectedTrackId) ?? candidates[0] ?? null;
  const isDrum = track?.type === 'drum';
  const def = track ? INSTRUMENTS[track.instrument] ?? INSTRUMENTS.piano : INSTRUMENTS.piano;
  const pressed = useComputerKeyboard(track?.id ?? null, octave);
  const params = track?.instrumentParams ?? instrumentDefaultParams('piano');

  useEffect(() => {
    if (track && track.id !== ui.selectedTrackId) setUI({ selectedTrackId: track.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id]);

  useEffect(() => midiManager.subscribe(() => setMidiRev((v) => v + 1)), []);

  const keys = useMemo(() => {
    const whites: number[] = [];
    const blacks: { pitch: number; left: number }[] = [];
    const startPitch = (octave + 1) * 12;
    for (let oct = 0; oct < 2; oct++) {
      const base = startPitch + oct * 12;
      for (const off of WHITE_OFFSETS) whites.push(base + off);
      for (const off of BLACK_AFTER) blacks.push({ pitch: base + off, left: whites.length });
    }
    whites.push(startPitch + 24);
    const total = whites.length;
    const blackPositions = blacks
      .map((b) => ({ pitch: b.pitch, left: (b.left / total) * 100 - 2.8 }))
      .filter((b) => b.left > 0);
    return { whites, blackPositions };
  }, [octave]);

  const setParam = (key: string, value: number) => {
    if (!track) return;
    updateProject((p) => {
      const t = p.tracks.find((x) => x.id === track.id);
      if (t) t.instrumentParams[key] = value;
    }, { coalesce: `inst-${track.id}-${key}` });
  };

  if (!track) {
    return (
      <div className="instrument-view">
        <div className="pr-empty" style={{ flex: 1 }}>
          <PianoIcon size={30} style={{ opacity: 0.5 }} />
          <div>还没有可演奏的乐器轨</div>
          <button
            className="btn primary"
            onClick={() => addTrack('instrument', { instrument: 'piano', name: '钢琴' })}
          >
            创建钢琴轨
          </button>
        </div>
      </div>
    );
  }

  const userPresetsFor = userPresets.filter((p) => p.instrument === track.instrument);

  const keyDown = (pitch: number) => {
    setMousePressed(pitch);
    engine.previewNote(track.id, pitch, 110, 0.7);
    liveNote(track.id, pitch, 110, true, engine.position());
  };
  const keyUp = (pitch: number) => {
    setMousePressed((cur) => (cur === pitch ? null : cur));
    liveNote(track.id, pitch, 0, false, engine.position());
  };

  return (
    <div className="instrument-view">
      <div className="inst-left">
        <div className="inst-title">{def.name}</div>
        <div className="inst-desc">{def.description}</div>
        <div className="midi-status">
          <MidiIcon size={12} />
          {midiManager.enabled
            ? midiManager.devices.length
              ? `MIDI 已连接 ${midiManager.devices.length} 台设备`
              : 'MIDI 已启用，未发现设备（使用虚拟键盘）'
            : 'MIDI 未启用，使用虚拟键盘或电脑键盘'}
          <button
            className="mini-action"
            style={{ marginLeft: 'auto' }}
            onClick={() => setUI({ midiDialogOpen: true })}
          >
            设置
          </button>
        </div>
        {isDrum ? (
          <div className="note-box" style={{ marginTop: 10 }}>
            鼓组轨道使用下方打击垫演奏。音色与音序可在「鼓机」视图编辑，鼓点会写入时间轴 MIDI 片段。
          </div>
        ) : (
          <>
            <select
              className="preset-select"
              value=""
              onChange={(e) => {
                const value = e.target.value;
                if (!value) return;
                if (value.startsWith('user:')) {
                  const preset = userPresets.find((p) => p.name === value.slice(5));
                  if (preset) {
                    updateProject((p) => {
                      const t = p.tracks.find((x) => x.id === track.id);
                      if (t) t.instrumentParams = { ...preset.params };
                    });
                    toast(`已加载预设「${preset.name}」`, 'success');
                  }
                } else {
                  const preset = def.presets.find((p) => p.name === value);
                  if (preset) {
                    updateProject((p) => {
                      const t = p.tracks.find((x) => x.id === track.id);
                      if (t) t.instrumentParams = { ...instrumentDefaultParams(track.instrument), ...preset.params };
                    });
                    toast(`已加载音色「${preset.name}」`, 'success');
                  }
                }
                e.target.value = '';
              }}
              title="音色预设"
            >
              <option value="">选择预设…</option>
              {def.presets.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
              {userPresetsFor.length > 0 && (
                <optgroup label="我的预设">
                  {userPresetsFor.map((p) => (
                    <option key={p.name} value={`user:${p.name}`}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            <div style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 8 }}>
              <div className="browser-section" style={{ paddingLeft: 0 }}>
                音色参数
              </div>
              {def.params.map((param) => (
                <ParamSlider
                  key={param.key}
                  label={param.label}
                  min={param.min}
                  max={param.max}
                  step={param.step}
                  unit={param.unit}
                  value={params[param.key] ?? param.default}
                  onChange={(v) => setParam(param.key, v)}
                />
              ))}
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <button
                className="btn small"
                onClick={() => {
                  const name = window.prompt('预设名称', `${def.name} 预设`);
                  if (!name) return;
                  const preset: UserPreset = {
                    instrument: track.instrument,
                    name: name.trim().slice(0, 30),
                    params: { ...params }
                  };
                  const next = [...userPresets.filter((p) => !(p.instrument === preset.instrument && p.name === preset.name)), preset];
                  setUserPresets(next);
                  localStorage.setItem('webdaw.userPresets', JSON.stringify(next));
                  toast(`预设「${preset.name}」已保存`, 'success');
                }}
              >
                <SaveIcon size={11} />
                保存预设
              </button>
              <button
                className="btn small"
                onClick={() => {
                  updateProject((p) => {
                    const t = p.tracks.find((x) => x.id === track.id);
                    if (t) t.instrumentParams = instrumentDefaultParams(track.instrument);
                  });
                  toast('已恢复默认音色参数');
                }}
              >
                重置音色
              </button>
            </div>
          </>
        )}
        {isDrum && (
          <div style={{ marginTop: 12 }}>
            <div className="browser-section" style={{ paddingLeft: 0 }}>
              鼓组设置
            </div>
            <div className="param-row">
              <div className="param-label">鼓组</div>
              <select
                className="select-mini"
                value={Math.round(params.kit ?? 1)}
                onChange={(e) => setParam('kit', Number(e.target.value))}
                style={{ flex: 1 }}
              >
                <option value={0}>808</option>
                <option value={1}>909</option>
                <option value={2}>Acoustic</option>
              </select>
              <div className="param-value" />
            </div>
            <ParamSlider
              label="调音"
              min={-12}
              max={12}
              step={1}
              unit="半音"
              value={params.tune ?? 0}
              onChange={(v) => setParam('tune', v)}
            />
          </div>
        )}
      </div>

      <div className="inst-right">
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 4 }}>
            {track.name} · {def.category}
          </div>
          <div className="hint-row">
            <span>
              <kbd>A</kbd> <kbd>W</kbd> <kbd>S</kbd> <kbd>E</kbd> <kbd>D</kbd> <kbd>F</kbd>{' '}
              <kbd>T</kbd> <kbd>G</kbd> <kbd>Y</kbd> <kbd>H</kbd> <kbd>U</kbd> <kbd>J</kbd>{' '}
              <kbd>K</kbd>
            </span>
            <span>电脑键盘演奏</span>
          </div>
        </div>

        {!isDrum ? (
          <div className="keyboard" style={{ position: 'relative' }}>
            {keys.whites.map((pitch) => (
              <div
                key={pitch}
                className={`key ${mousePressed === pitch || pressed.includes(pitch) ? 'pressed' : ''}`}
                onPointerDown={() => keyDown(pitch)}
                onPointerUp={() => keyUp(pitch)}
                onPointerLeave={() => mousePressed === pitch && keyUp(pitch)}
                title={noteName(pitch)}
              >
                <span className="key-label">{noteName(pitch)}</span>
              </div>
            ))}
            {keys.blackPositions.map((b) => (
              <div
                key={b.pitch}
                className={`key black ${mousePressed === b.pitch || pressed.includes(b.pitch) ? 'pressed' : ''}`}
                style={{ left: `${b.left}%` }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  keyDown(b.pitch);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  keyUp(b.pitch);
                }}
                onPointerLeave={() => mousePressed === b.pitch && keyUp(b.pitch)}
                title={noteName(b.pitch)}
              />
            ))}
          </div>
        ) : (
          <div className="drum-pads">
            {DRUM_LANES.map((lane) => (
              <button
                key={lane.key}
                className="drum-pad"
                onPointerDown={() => keyDown(lane.pitch)}
                onPointerUp={() => keyUp(lane.pitch)}
                onPointerLeave={() => mousePressed === lane.pitch && keyUp(lane.pitch)}
                style={{ borderColor: mousePressed === lane.pitch ? lane.color : undefined }}
              >
                <span style={{ width: 8, height: 8, borderRadius: 4, background: lane.color }} />
                <b style={{ fontSize: 11 }}>{lane.label}</b>
                <span style={{ fontSize: 8.5, color: 'var(--text-mute)' }}>{noteName(lane.pitch)}</span>
              </button>
            ))}
          </div>
        )}

        <div className="row" style={{ alignItems: 'center', gap: 10 }}>
          <button className="btn small" onClick={() => setOctave((o) => Math.max(0, o - 1))}>
            八度 -
          </button>
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-dim)' }}>
            C{octave} – C{octave + 2}
          </span>
          <button className="btn small" onClick={() => setOctave((o) => Math.min(7, o + 1))}>
            八度 +
          </button>
          <div className="toolbar-sep" />
          <button
            className="btn small"
            onClick={() =>
              engine.audition(
                track.instrument,
                params,
                (octave + 1) * 12,
                0.8,
                1.2
              )
            }
          >
            <KeyboardIcon size={12} />
            试听 C{octave}
          </button>
          <button
            className="btn small"
            onClick={() => setUI({ view: 'mixer', showEffects: true, effectsTrackId: track.id })}
          >
            <SlidersIcon size={12} />
            轨道效果链
          </button>
        </div>
        <div className="midi-status">
          {track.armed ? (
            <>
              <span className="status-dot ok" /> 该轨道已启用录音准备（R），按录音键可录制演奏
            </>
          ) : (
            <>在轨道头按下 R 可录制 MIDI 演奏</>
          )}
        </div>
      </div>
    </div>
  );
}
