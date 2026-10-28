import { useEffect, useState } from 'react';
import { useDAW } from '../state/store';
import { engine } from '../audio/engine';
import { useInterval } from '../hooks/useEngine';
import { midiManager } from '../midi/devices';

export function StatusBar() {
  const project = useDAW((s) => s.project);
  const ui = useDAW((s) => s.ui);
  const dirty = useDAW((s) => s.dirty);
  const lastSavedAt = useDAW((s) => s.lastSavedAt);
  const [audioInfo, setAudioInfo] = useState({ state: '未初始化', rate: 0, latency: 0 });
  const [midiRev, setMidiRev] = useState(0);

  useInterval(() => {
    setAudioInfo({
      state: engine.contextState,
      rate: engine.ctx?.sampleRate ?? 0,
      latency: engine.ctx ? Math.round((engine.ctx.baseLatency || 0) * 1000) : 0
    });
  }, 800);

  useEffect(() => midiManager.subscribe(() => setMidiRev((v) => v + 1)), []);

  const clipCount = project.tracks.reduce((n, t) => n + t.clips.length, 0);
  const noteCount = project.tracks.reduce(
    (n, t) => n + t.clips.reduce((m, c) => m + (c.kind === 'midi' ? c.notes.length : 0), 0),
    0
  );
  const stateOk = audioInfo.state === 'running';
  const midiText = !midiManager.supported
    ? 'MIDI 不可用'
    : !midiManager.enabled
      ? 'MIDI 未启用'
      : midiManager.devices.length > 0
        ? `MIDI ${midiManager.devices.length} 台`
        : 'MIDI 已启用 · 无设备';

  return (
    <footer className="statusbar">
      <span>
        <i className={`status-dot ${stateOk ? 'ok' : audioInfo.state === 'suspended' ? 'warn' : ''}`} />
        音频引擎 {audioInfo.state === 'running' ? '运行中' : audioInfo.state === 'suspended' ? '已挂起（点击播放启用）' : '未初始化'}
      </span>
      {audioInfo.rate > 0 && <span className="mono">{audioInfo.rate / 1000} kHz</span>}
      {audioInfo.rate > 0 && <span className="mono">延迟 ~{audioInfo.latency} ms</span>}
      <span>
        {project.tracks.length} 轨 · {clipCount} 片段 · {noteCount} 音符
      </span>
      <span>
        选中 {ui.selectedClipIds.length} 片段
        {ui.selectedNoteIds.length > 0 ? ` · ${ui.selectedNoteIds.length} 音符` : ''}
      </span>
      <span className={midiManager.devices.length === 0 ? '' : 'mono'}>{midiText}</span>
      <div className="status-right">
        <span>{dirty ? '有未保存修改' : lastSavedAt ? '所有修改已保存' : '自动保存已开启'}</span>
        <span>吸附 {ui.snap === 0 ? '关' : ui.snap === 1 ? '1 拍' : `1/${Math.round(4 / ui.snap)}`}</span>
        <span className="mono">{Math.round(ui.zoom)} px/拍</span>
      </div>
    </footer>
  );
}
