import { useTheme } from '../state/theme';
import { useEffect, useRef, useState } from 'react';
import { useDAW } from '../state/store';
import { engine } from '../audio/engine';
import { recorder } from '../audio/recorder';
import { DEMO_LIBRARY } from '../state/demos';
import { usePeak, usePlayhead, useTransport } from '../hooks/useEngine';
import { formatBarsBeatsTicks, formatTime } from '../utils/music';
import {
  DownloadIcon,
  FolderOpen,
  HeadphonesIcon,
  LoopIcon,
  MetroIcon,
  MidiIcon,
  NewIcon,
  PauseIcon,
  PlayIcon,
  RecordIcon,
  RedoIcon,
  SaveIcon,
  StarIcon,
  StopIcon,
  UndoIcon,
  UploadIcon,
  VolumeIcon
} from './icons';

const TIME_SIGS = [
  [4, 4],
  [3, 4],
  [6, 8],
  [5, 4],
  [7, 8],
  [2, 4]
];

export function TopBar() {
  const { isLight, toggle } = useTheme();
  const themeLabel = isLight ? '切换到深色主题' : '切换到白色主题';
  const project = useDAW((s) => s.project);
  const ui = useDAW((s) => s.ui);
  const past = useDAW((s) => s.past.length);
  const future = useDAW((s) => s.future.length);
  const dirty = useDAW((s) => s.dirty);
  const saving = useDAW((s) => s.saving);
  const lastSavedAt = useDAW((s) => s.lastSavedAt);
  const updateProject = useDAW((s) => s.updateProject);
  const setUI = useDAW((s) => s.setUI);
  const undo = useDAW((s) => s.undo);
  const redo = useDAW((s) => s.redo);
  const importAudioFiles = useDAW((s) => s.importAudioFiles);
  const importMidiFiles = useDAW((s) => s.importMidiFiles);
  const stopRecording = useDAW((s) => s.stopRecording);
  const startRecording = useDAW((s) => s.startRecording);
  const saveProject = useDAW((s) => s.saveProject);
  const toggleMetronome = useDAW((s) => s.toggleMetronome);
  const toast = useDAW((s) => s.toast);
  const { playing, recording } = useTransport();
  const [nameDraft, setNameDraft] = useState(project.name);
  const [bpmDraft, setBpmDraft] = useState(String(project.bpm));
  const [metroOpen, setMetroOpen] = useState(false);
  const audioInput = useRef<HTMLInputElement>(null);
  const midiInput = useRef<HTMLInputElement>(null);

  useEffect(() => setNameDraft(project.name), [project.name]);
  useEffect(() => setBpmDraft(String(project.bpm)), [project.bpm]);
  useEffect(() => {
    if (!metroOpen) return;
    const close = () => setMetroOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [metroOpen]);

  const commitName = () => {
    const value = nameDraft.trim() || 'Untitled Project';
    if (value !== project.name) {
      updateProject((p) => {
        p.name = value;
      }, { coalesce: 'project-name' });
    }
    setNameDraft(value);
  };

  const commitBpm = () => {
    const value = Math.round(Number(bpmDraft));
    if (!Number.isFinite(value)) {
      setBpmDraft(String(project.bpm));
      return;
    }
    const bpm = Math.max(20, Math.min(300, value));
    setBpmDraft(String(bpm));
    if (bpm !== project.bpm) {
      updateProject((p) => {
        p.bpm = bpm;
      }, { coalesce: 'bpm' });
      toast(`BPM 已设为 ${bpm}`);
    }
  };

  const masterDb = Math.max(-60, 20 * Math.log10(Math.max(0.00001, project.master.volume)));

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">W</div>
        <button className="icon-btn" title={themeLabel} aria-label={themeLabel} onClick={toggle}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {isLight ? <path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z"/> : <>
              <circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>
            </>}
          </svg>
        </button>
        <div>
          <div className="brand-name">WEB DAW</div>
          <div className="brand-sub">STUDIO</div>
        </div>
      </div>

      <div className="tb-group no-line">
        <input
          className="project-name"
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          title="工程名称（点击编辑）"
        />
        <span className={`dirty-dot ${dirty ? '' : 'clean'}`} title={dirty ? '有未保存的修改' : '已保存'} />
      </div>

      <div className="tb-group">
        <button
          className="icon-btn"
          title="新建工程（Ctrl+N）"
          onClick={() => {
            if (dirty && !window.confirm('当前工程有未保存的修改，确定新建吗？')) return;
            useDAW.getState().newProject(false);
            setUI({ welcome: false });
          }}
        >
          <NewIcon />
        </button>
        <button className="icon-btn" title="打开工程" onClick={() => setUI({ openDialogOpen: true })}>
          <FolderOpen />
        </button>
        <button
          className="icon-btn"
          title="保存工程（Ctrl+S）"
          onClick={() => saveProject(false)}
          disabled={saving}
        >
          <SaveIcon />
        </button>
        <button
          className="icon-btn demo-open-btn"
          title={`示例工程库（${DEMO_LIBRARY.length} 种风格）`}
          onClick={() => setUI({ demoDialogOpen: true })}
        >
          <StarIcon size={14} />
        </button>
        <button className="icon-btn" title="撤销（Ctrl+Z）" onClick={undo} disabled={past === 0}>
          <UndoIcon />
        </button>
        <button className="icon-btn" title="重做（Ctrl+Y）" onClick={redo} disabled={future === 0}>
          <RedoIcon />
        </button>
      </div>

      <div className="tb-group">
        <button
          className="transport-btn"
          title="停止"
          onClick={() => {
            if (recording) stopRecording();
            engine.stop();
          }}
        >
          <StopIcon size={14} />
        </button>
        <button
          className="transport-btn play"
          title={playing ? '暂停（Space）' : '播放（Space）'}
          onClick={() => engine.toggle()}
        >
          {playing ? <PauseIcon size={15} /> : <PlayIcon size={15} />}
        </button>
        <button
          className={`transport-btn rec ${recording ? 'armed' : ''}`}
          title={recording ? '停止录音' : '录音（音频需麦克风权限 / MIDI 需勾选 R）'}
          onClick={() => {
            if (recording) stopRecording();
            else startRecording();
          }}
        >
          <RecordIcon size={13} />
        </button>
        <button
          className={`transport-btn ${ui.monitorInput ? 'active' : ''}`}
          style={ui.monitorInput ? { color: 'var(--accent)', borderColor: 'rgba(77,163,255,0.5)' } : undefined}
          title={ui.monitorInput ? '输入监听已开启（请使用耳机避免啸叫）' : '开启输入监听'}
          onClick={() => {
            const next = !ui.monitorInput;
            setUI({ monitorInput: next });
            toast(next ? '已开启录音输入监听（建议佩戴耳机）' : '已关闭输入监听');
          }}
        >
          <HeadphonesIcon size={13} />
        </button>
        {recording && <RecordStatus />}
      </div>

      <div className="tb-group">
        <PositionReadout bpm={project.bpm} num={project.timeSigNum} den={project.timeSigDen} />
      </div>

      <div className="tb-group">
        <div className="bpm-control">
          <input
            className="mono"
            type="number"
            min={20}
            max={300}
            value={bpmDraft}
            onChange={(e) => setBpmDraft(e.target.value)}
            onBlur={commitBpm}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
            title="速度 BPM"
          />
          <label>BPM</label>
        </div>
        <select
          className="select-mini"
          value={`${project.timeSigNum}/${project.timeSigDen}`}
          onChange={(e) => {
            const [n, d] = e.target.value.split('/').map(Number);
            updateProject((p) => {
              p.timeSigNum = n;
              p.timeSigDen = d;
            });
          }}
          title="拍号"
        >
          {TIME_SIGS.map(([n, d]) => (
            <option key={`${n}/${d}`} value={`${n}/${d}`}>
              {n}/{d}
            </option>
          ))}
        </select>
        <button
          className={`icon-btn ${project.loop.enabled ? 'active' : ''}`}
          title="循环播放（拖动标尺设置循环区间）"
          onClick={() =>
            updateProject((p) => {
              p.loop.enabled = !p.loop.enabled;
              if (p.loop.enabled && p.loop.end <= p.loop.start + 0.25) {
                const barLen = (p.timeSigNum * 4) / Math.max(1, p.timeSigDen);
                p.loop.end = p.loop.start + barLen;
              }
            })
          }
        >
          <LoopIcon />
        </button>
        <span style={{ position: 'relative', display: 'inline-flex' }}>
          <button
            className={`icon-btn ${ui.metronome ? 'active' : ''}`}
            title={`节拍器 ${ui.metronome ? '开' : '关'}（右键设置音量）`}
            onClick={toggleMetronome}
            onContextMenu={(e) => {
              e.preventDefault();
              setMetroOpen((v) => !v);
            }}
          >
            <MetroIcon />
          </button>
          {metroOpen && (
            <div className="metro-pop" onPointerDown={(e) => e.stopPropagation()}>
              <div style={{ fontSize: 10, color: 'var(--text-mute)', marginBottom: 6 }}>
                节拍器音量
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={ui.metronomeVolume}
                onChange={(e) => {
                  const vol = Number(e.target.value);
                  setUI({ metronomeVolume: vol });
                  engine.setMetronome(ui.metronome, vol);
                }}
                style={{ width: '100%' }}
              />
              <div className="row" style={{ justifyContent: 'space-between', marginTop: 6 }}>
                <button className="mini-action" onClick={toggleMetronome}>
                  {ui.metronome ? '关闭节拍器' : '开启节拍器'}
                </button>
                <span className="mono" style={{ fontSize: 10 }}>
                  {Math.round(ui.metronomeVolume * 100)}%
                </span>
              </div>
            </div>
          )}
        </span>
      </div>

      <div className="tb-group">
        <div className="master-block">
          <VolumeIcon size={14} className="text-mute" style={{ color: 'var(--text-mute)' }} />
          <input
            type="range"
            min={0}
            max={1.5}
            step={0.005}
            value={project.master.volume}
            onChange={(e) =>
              updateProject((p) => {
                p.master.volume = Number(e.target.value);
              }, { coalesce: 'master-vol' })
            }
            title={`主输出 ${masterDb.toFixed(1)} dB`}
          />
          <MasterMeter />
        </div>
      </div>

      <div className="topbar-actions">
        <span className="save-state">
          {saving
            ? '保存中…'
            : dirty
              ? '未保存'
              : lastSavedAt
                ? `已保存 ${new Date(lastSavedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`
                : '新建工程'}
        </span>
        <button className="icon-btn" title="导入音频文件" onClick={() => audioInput.current?.click()}>
          <UploadIcon />
        </button>
        <button className="icon-btn" title="导入 MIDI 文件" onClick={() => midiInput.current?.click()}>
          <MidiIcon />
        </button>
        <button className="icon-btn" title="导出音频（WAV / MP3）" onClick={() => setUI({ exportDialogOpen: true })}>
          <DownloadIcon />
        </button>
        <button
          className="icon-btn"
          title="MIDI 设备设置"
          onClick={() => setUI({ midiDialogOpen: true })}
        >
          <MetroIcon size={15} style={{ display: 'none' }} />
          <span style={{ fontSize: 10, fontWeight: 700 }}>MIDI</span>
        </button>
        <button className="icon-btn" title="快捷键与帮助" onClick={() => setUI({ welcome: true })}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>?</span>
        </button>
      </div>

      <input
        ref={audioInput}
        type="file"
        accept="audio/*,.wav,.mp3,.ogg,.m4a,.flac,.webm,.aiff"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) importAudioFiles(files);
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
    </header>
  );
}

function PositionReadout({ bpm, num, den }: { bpm: number; num: number; den: number }) {
  const beat = usePlayhead();
  const barLen = (num * 4) / Math.max(1, den);
  return (
    <div className="pos-display">
      <span className="pos-bars mono">{formatBarsBeatsTicks(beat, barLen)}</span>
      <span className="pos-time mono">
        {formatTime((beat * 60) / bpm)} · {bpm} BPM
      </span>
    </div>
  );
}

function MasterMeter() {
  const peak = usePeak(() => engine.getMasterPeak());
  const pct = Math.min(
    100,
    Math.max(0, ((20 * Math.log10(Math.max(0.00001, peak)) + 60) / 60) * 100)
  );
  return (
    <div className="meter-h" title="主输出电平">
      <div className="meter-h-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

function RecordStatus() {
  const peak = usePeak(() => recorder.getLevel(), true);
  const pct = Math.min(
    100,
    Math.max(0, ((20 * Math.log10(Math.max(0.00001, peak)) + 60) / 60) * 100)
  );
  return (
    <span className="rec-indicator">
      <span className="rec-dot" />
      REC
      <div className="meter-h" style={{ width: 38, marginLeft: 4 }}>
        <div className="meter-h-fill" style={{ width: `${pct}%` }} />
      </div>
    </span>
  );
}
