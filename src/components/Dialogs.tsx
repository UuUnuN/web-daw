import { useEffect, useMemo, useRef, useState } from 'react';
import { useDAW } from '../state/store';
import { Modal } from './ui';
import { MP3_RATES, type Mp3Bitrate } from '../audio/mp3';
import { projectEndBeat } from '../state/factory';
import { midiManager } from '../midi/devices';
import { barLengthBeats, noteName } from '../utils/music';
import { DownloadIcon, FolderIcon, MidiIcon, SearchIcon, StarIcon, TrashIcon, UploadIcon } from './icons';
import { DEFAULT_DEMO_ID, DEMO_FAMILIES, DEMO_LIBRARY, type DemoFamily } from '../state/demos';

export function ExportDialog() {
  const project = useDAW((s) => s.project);
  const ui = useDAW((s) => s.ui);
  const state = useDAW((s) => s.exportState);
  const exportAudio = useDAW((s) => s.exportAudio);
  const setExportState = useDAW((s) => s.setExportState);
  const setUI = useDAW((s) => s.setUI);
  const [range, setRange] = useState<'project' | 'loop' | 'custom'>('project');
  const [sampleRate, setSampleRate] = useState(44100);
  const [format, setFormat] = useState<'wav' | 'mp3'>('wav');
  const [bitrate, setBitrate] = useState<Mp3Bitrate>(192);
  const mp3 = format === 'mp3';
  const rate = mp3 && sampleRate > 48000 ? sampleRate / 2 : sampleRate;
  const [bitDepth, setBitDepth] = useState<16 | 24>(16);
  const projectBeats = projectEndBeat(project);
  const barLen = barLengthBeats(project.timeSigNum, project.timeSigDen);
  const [startBar, setStartBar] = useState(1);
  const [endBar, setEndBar] = useState(Math.ceil(projectBeats / barLen));

  const startBeat = Math.max(0, (startBar - 1) * barLen);
  const endBeat = Math.max(startBeat + 1, endBar * barLen);
  const secs =
    range === 'loop'
      ? ((project.loop.end - project.loop.start) * 60) / project.bpm
      : range === 'custom'
        ? ((endBeat - startBeat) * 60) / project.bpm
        : (projectBeats * 60) / project.bpm;
  const duration = secs + 1.5;
  const sizeMb = duration * (mp3 ? bitrate * 1000 / 8 : rate * 2 * bitDepth / 8) / (1024 * 1024);

  const close = () => {
    if (state.active) return;
    setUI({ exportDialogOpen: false });
    setExportState({ error: null, progress: 0, message: '' });
  };

  return (
    <Modal
      title="导出音频"
      onClose={close}
      footer={
        <>
          <button className="btn" onClick={close} disabled={state.active}>
            关闭
          </button>
          <button
            className="btn primary"
            disabled={state.active}
            onClick={() =>
              exportAudio({
                range,
                startBeat,
                endBeat,
                format,
                bitrate,
                sampleRate: rate,
                bitDepth
              })
            }
          >
            <DownloadIcon size={13} />
            开始导出 {format.toUpperCase()}
          </button>
        </>
      }
    >
      <fieldset disabled={state.active} style={{display:'contents',border:0,padding:0,margin:0}}>
      <div className="field">
        <label>文件格式</label>
        <div className="radio-group">
          {(['wav', 'mp3'] as const).map(f => (
            <button key={f} className={`radio-pill ${format === f ? 'active' : ''}`}
              aria-pressed={format === f} onClick={() => setFormat(f)}>
              {f.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>导出范围</label>
        <div className="radio-group">
          <button
            className={`radio-pill ${range === 'project' ? 'active' : ''}`}
            onClick={() => setRange('project')}
          >
            整个工程
          </button>
          <button
            className={`radio-pill ${range === 'loop' ? 'active' : ''}`}
            onClick={() => setRange('loop')}
            disabled={!project.loop.enabled}
            title={project.loop.enabled ? '' : '请先在编曲区开启循环'}
          >
            循环区间
          </button>
          <button
            className={`radio-pill ${range === 'custom' ? 'active' : ''}`}
            onClick={() => setRange('custom')}
          >
            自定义小节
          </button>
        </div>
      </div>

      {range === 'custom' && (
        <div className="row grow">
          <div className="field">
            <label>起始小节</label>
            <input
              type="number"
              min={1}
              value={startBar}
              onChange={(e) => {
                const start = Math.max(1, Number(e.target.value) || 1);
                setStartBar(start);
                setEndBar(Math.max(start, endBar));
              }}
            />
          </div>
          <div className="field">
            <label>结束小节</label>
            <input
              type="number"
              min={startBar}
              value={endBar}
              onChange={(e) => setEndBar(Math.max(startBar, Number(e.target.value) || 1))}
            />
          </div>
        </div>
      )}

      <div className="row grow">
        <div className="field">
          <label>采样率</label>
          <select aria-label="采样率" value={rate} onChange={(e) => setSampleRate(Number(e.target.value))}>
            <option value={44100}>44,100 Hz</option>
            <option value={48000}>48,000 Hz</option>
            {!mp3 && <option value={88200}>88,200 Hz</option>}
            {!mp3 && <option value={96000}>96,000 Hz</option>}
          </select>
        </div>
        <div className="field">
          {mp3 ? <>
            <label>码率</label>
            <select aria-label="码率" value={bitrate} onChange={e => setBitrate(Number(e.target.value) as Mp3Bitrate)}>
              {MP3_RATES.map(b => <option key={b} value={b}>{b} kbps</option>)}
            </select>
          </> : <>
          <label>位深</label>
          <select value={bitDepth} onChange={(e) => setBitDepth(Number(e.target.value) === 24 ? 24 : 16)}>
            <option value={16}>16 bit (PCM)</option>
            <option value={24}>24 bit (PCM)</option>
          </select>
          </>}
        </div>
      </div>
      </fieldset>

      <div className="note-box">
        预计时长 <b className="mono">{duration.toFixed(2)}s</b> · 立体声 {format.toUpperCase()} 约{' '}
        <b className="mono">{sizeMb.toFixed(2)} MB</b>
        <br />
        导出使用与实时播放相同的乐器、效果器链、音量与声像设置进行离线渲染（包含 1.5s 效果尾音）。
        实时麦克风输入不作为离线信号参与渲染，请在录音后将其作为音频片段导出。
      </div>

      {(state.active || state.progress > 0) && (
        <div>
          <div className="progress">
            <div className="progress-fill" style={{ width: `${Math.round(state.progress * 100)}%` }} />
          </div>
          <div className="row" style={{ marginTop: 6, justifyContent: 'space-between' }}>
            <span style={{ fontSize: 10.5, color: 'var(--text-mute)' }}>{state.message}</span>
            <span className="mono" style={{ fontSize: 10.5 }}>
              {Math.round(state.progress * 100)}%
            </span>
          </div>
        </div>
      )}
      {state.error && <div className="error-text">{state.error}</div>}
    </Modal>
  );
}

export function DemoDialog() {
  const setUI = useDAW((s) => s.setUI);
  const loadDemo = useDAW((s) => s.loadDemo);
  const dirty = useDAW((s) => s.dirty);
  const editDepth = useDAW((s) => s.past.length);
  const [query, setQuery] = useState('');
  const [family, setFamily] = useState<DemoFamily | 'all'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DEMO_LIBRARY.filter((d) => {
      if (family !== 'all' && d.family !== family) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.genre.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        d.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [query, family]);

  const load = (id: string) => {
    if (dirty && editDepth > 0 && !window.confirm('当前工程有未保存的修改，加载示例工程会替换它。继续吗？')) return;
    loadDemo(id);
    setUI({ demoDialogOpen: false, view: 'arrange' });
  };

  const familyLabel = (f: DemoFamily) => DEMO_FAMILIES.find((x) => x.id === f)?.label ?? '';

  return (
    <Modal
      title={`示例工程库 · ${DEMO_LIBRARY.length} 个风格`}
      width={960}
      onClose={() => setUI({ demoDialogOpen: false })}
      footer={
        <>
          <button className="btn" onClick={() => setUI({ demoDialogOpen: false })}>
            关闭
          </button>
          <button
            className="btn"
            onClick={() => {
              const pool = filtered.length ? filtered : DEMO_LIBRARY;
              load(pool[Math.floor(Math.random() * pool.length)].id);
            }}
          >
            <StarIcon size={13} />
            随机加载一个
          </button>
          <button className="btn primary" onClick={() => load(DEFAULT_DEMO_ID)}>
            经典示例 Neon Nights
          </button>
        </>
      }
    >
      <div className="note-box">
        所有示例都由内置合成乐器实时生成，不包含外部采样。载入后按空格即可播放，也可以继续改音符、换音色、加效果器后保存成自己的工程。
      </div>
      <div className="demo-toolbar">
        <div className="demo-search">
          <SearchIcon size={13} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索风格、名称、标签…"
          />
        </div>
        <span className="demo-count mono">
          {filtered.length} / {DEMO_LIBRARY.length}
        </span>
      </div>
      <div className="demo-filters">
        {DEMO_FAMILIES.map((f) => (
          <button
            key={f.id}
            className={`demo-filter ${family === f.id ? 'active' : ''}`}
            onClick={() => setFamily(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>
      {filtered.length === 0 ? (
        <div className="note-box">没有匹配的示例，试试其他关键词或分类。</div>
      ) : (
        <div className="demo-grid">
          {filtered.map((d) => (
            <button
              key={d.id}
              className="demo-card"
              style={{ borderLeftColor: d.accent }}
              onClick={() => load(d.id)}
            >
              <div className="demo-card-head">
                <span className="demo-family" style={{ color: d.accent }}>
                  {familyLabel(d.family)}
                </span>
                <span className="demo-bpm mono">{d.bpm} BPM</span>
              </div>
              <div className="demo-name">{d.name}</div>
              <div className="demo-genre">{d.genre}</div>
              <p className="demo-desc">{d.description}</p>
              <div className="demo-tags">
                {d.tags.map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </div>
              <div className="demo-meta mono">
                <span>{d.keyLabel}</span>
                <span>{d.meter}</span>
                <span>{d.bars} 小节</span>
                <span>{d.seconds}s</span>
                <span>{d.tracks} 轨</span>
              </div>
              <div className="demo-load" style={{ color: d.accent }}>
                载入工程 →
              </div>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

export function OpenDialog() {
  const setUI = useDAW((s) => s.setUI);
  const refreshSaveList = useDAW((s) => s.refreshSaveList);
  const loadProjectById = useDAW((s) => s.loadProjectById);
  const deleteSave = useDAW((s) => s.deleteSave);
  const saveProjectAs = useDAW((s) => s.saveProjectAs);
  const exportProjectFile = useDAW((s) => s.exportProjectFile);
  const importProjectFile = useDAW((s) => s.importProjectFile);
  const newProject = useDAW((s) => s.newProject);
  const dirty = useDAW((s) => s.dirty);
  const [list, setList] = useState<{ id: string; name: string; updatedAt: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [includeAssets, setIncludeAssets] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = async () => {
    setLoading(true);
    const items = await refreshSaveList();
    setList(items);
    setLoading(false);
  };

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Modal
      title="工程管理"
      onClose={() => setUI({ openDialogOpen: false })}
      footer={
        <>
          <button className="btn" onClick={() => setUI({ openDialogOpen: false })}>
            关闭
          </button>
          <button
            className="btn"
            onClick={async () => {
              await saveProjectAs();
              reload();
            }}
          >
            另存为副本
          </button>
          <button className="btn primary" onClick={() => fileRef.current?.click()}>
            <UploadIcon size={13} />
            导入工程文件
          </button>
        </>
      }
    >
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>本地已保存的工程（IndexedDB）</span>
        <div className="row">
          <button
            className="btn small"
            onClick={() => setUI({ openDialogOpen: false, demoDialogOpen: true })}
          >
            <StarIcon size={12} />
            示例工程库
          </button>
          <button className="btn small" onClick={() => newProject(false)}>
            新建空工程
          </button>
        </div>
      </div>
      <div className="save-list">
        {loading && <div className="note-box">正在读取本地工程…</div>}
        {!loading && list.length === 0 && (
          <div className="note-box">还没有保存的工程。使用顶部保存按钮（Ctrl+S）将工程保存到本地。</div>
        )}
        {list.map((item) => (
          <div className="save-row" key={item.id}>
            <FolderIcon size={14} style={{ color: 'var(--accent)' }} />
            <span className="name">{item.name}</span>
            <span className="time mono">{new Date(item.updatedAt).toLocaleString('zh-CN')}</span>
            <button
              className="btn small primary"
              onClick={async () => {
                if (dirty && !window.confirm('当前工程有未保存的修改，仍要打开其他工程吗？')) return;
                await loadProjectById(item.id);
                setUI({ openDialogOpen: false });
              }}
            >
              打开
            </button>
            <button
              className="icon-btn"
              title="删除该工程"
              onClick={async () => {
                if (!window.confirm(`确定删除工程「${item.name}」吗？此操作不可恢复。`)) return;
                await deleteSave(item.id);
                reload();
              }}
            >
              <TrashIcon size={13} />
            </button>
          </div>
        ))}
      </div>

      <div className="row" style={{ justifyContent: 'space-between', marginTop: 4 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: 'var(--text-mute)' }}>
          <input
            type="checkbox"
            checked={includeAssets}
            onChange={(e) => setIncludeAssets(e.target.checked)}
          />
          导出 .wdaw.json 时内嵌音频资源（体积更大，便于迁移）
        </label>
        <button className="btn small" onClick={() => exportProjectFile(includeAssets)}>
          <DownloadIcon size={12} />
          导出工程文件
        </button>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept=".json,.wdaw,application/json"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (file) {
            if (dirty && !window.confirm('导入工程将替换当前工程，未保存的修改会丢失。继续吗？')) {
              e.target.value = '';
              return;
            }
            await importProjectFile(file);
            setUI({ openDialogOpen: false });
          }
          e.target.value = '';
        }}
      />
    </Modal>
  );
}

export function MidiDialog() {
  const setUI = useDAW((s) => s.setUI);
  const project = useDAW((s) => s.project);
  const ui = useDAW((s) => s.ui);
  const updateProject = useDAW((s) => s.updateProject);
  const [, force] = useState(0);
  const [enabling, setEnabling] = useState(false);

  useEffect(() => midiManager.subscribe(() => force((v) => v + 1)), []);

  const armed = project.tracks.find((t) => t.armed);
  const selected = project.tracks.find((t) => t.id === ui.selectedTrackId);

  return (
    <Modal
      title="MIDI 设备"
      onClose={() => setUI({ midiDialogOpen: false })}
      footer={
        <button className="btn primary" onClick={() => setUI({ midiDialogOpen: false })}>
          完成
        </button>
      }
    >
      <div className="note-box">
        Web MIDI API 仅在 Chrome / Edge 等 Chromium 浏览器中可用，并要求页面通过
        HTTPS 或 localhost 访问。若无法使用，可通过「乐器」页面的虚拟键盘演奏，并用电脑键盘录制
        MIDI 音符。
      </div>

      {!midiManager.supported ? (
        <div className="error-text">当前浏览器不支持 Web MIDI API。请改用 Chrome / Edge，或使用虚拟键盘。</div>
      ) : (
        <>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>
              {midiManager.enabled ? `已启用 · ${midiManager.devices.length} 个输入设备` : '尚未授权 MIDI 访问'}
            </span>
            <button
              className="btn small primary"
              disabled={enabling}
              onClick={async () => {
                setEnabling(true);
                await midiManager.enable();
                setEnabling(false);
                force((v) => v + 1);
              }}
            >
              <MidiIcon size={13} />
              {midiManager.enabled ? '重新扫描设备' : '授权并启用 MIDI'}
            </button>
          </div>
          {midiManager.error && <div className="error-text">{midiManager.error}</div>}
          <div className="save-list">
            {midiManager.devices.length === 0 && (
              <div className="note-box">未检测到已连接的 MIDI 输入设备。</div>
            )}
            {midiManager.devices.map((d) => (
              <div className="save-row" key={d.id}>
                <span className="status-dot ok" />
                <span className="name">
                  {d.name}
                  <span style={{ color: 'var(--text-mute)', fontSize: 9.5, marginLeft: 6 }}>
                    {d.manufacturer}
                  </span>
                </span>
                <span className="chip">已连接</span>
              </div>
            ))}
          </div>
          {midiManager.lastEvent && (
            <div className="note-box mono">
              最近事件：{noteName(midiManager.lastEvent.pitch)} ·{' '}
              {midiManager.lastEvent.on ? 'Note On' : 'Note Off'} ·{' '}
              {new Date(midiManager.lastEvent.at).toLocaleTimeString('zh-CN')}
            </div>
          )}
        </>
      )}

      <div className="field">
        <label>录音目标（勾选 R 的乐器/鼓组轨道将录制 MIDI，勾选 R 的音频轨将录制麦克风）</label>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {project.tracks.map((t) => (
            <button
              key={t.id}
              className={`radio-pill ${t.armed ? 'active' : ''}`}
              onClick={() =>
                updateProject((p) => {
                  const tr = p.tracks.find((x) => x.id === t.id);
                  if (!tr) return;
                  const next = !tr.armed;
                  if (tr.type === 'audio' && next) {
                    for (const other of p.tracks) if (other.type === 'audio') other.armed = false;
                  }
                  tr.armed = next;
                })
              }
              title={`${t.name}（${t.type}）`}
            >
              {t.armed ? 'R ' : ''}
              {t.name}
            </button>
          ))}
        </div>
      </div>
      <div className="note-box">
        当前选中轨道：<b>{selected?.name ?? '无'}</b> · 录音目标：
        <b>{armed ? armed.name : '未设置（将自动创建音频轨）'}</b>
        <br />
        在乐器轨上勾选 R 后按下录音按钮，即可录制外部 MIDI 键盘的演奏；停止录音后会自动生成 MIDI 片段。
      </div>
    </Modal>
  );
}

export function HelpDialog() {
  const setUI = useDAW((s) => s.setUI);
  const newProject = useDAW((s) => s.newProject);
  const shortcuts = useMemo(
    () => [
      ['Space', '播放 / 暂停'],
      ['Ctrl + S', '保存工程'],
      ['Ctrl + Z / Y', '撤销 / 重做'],
      ['Ctrl + C / V', '复制 / 粘贴片段或音符'],
      ['Delete', '删除选中片段或音符'],
      ['Ctrl + A', '全选片段'],
      ['Ctrl + D', '复制选中片段到右侧'],
      ['Ctrl + 滚轮', '在编曲区缩放时间轴'],
      ['Shift + 滚轮', '钢琴卷帘中横向滚动'],
      ['双击片段', '打开钢琴卷帘 / 音频编辑器'],
      ['拖动标尺', '定位播放头'],
      ['拖动标尺顶部蓝条', '设置循环区间'],
      ['Shift + 拖动空白', '框选音符 / 片段'],
      ['右键', '上下文菜单']
    ],
    []
  );

  return (
    <Modal
      title="Web DAW · 快速上手"
      width={620}
      onClose={() => setUI({ welcome: false })}
      footer={
        <>
          <button
            className="btn"
            onClick={() => {
              setUI({ welcome: false, view: 'piano' });
            }}
          >
            打开钢琴卷帘
          </button>
          <button
            className="btn primary"
            onClick={() => {
              setUI({ welcome: false });
            }}
          >
            开始创作
          </button>
        </>
      }
    >
      <div className="note-box">
        这是一个运行在浏览器中的完整音乐制作工作站：所有轨道、乐器和效果器都接入真实的 Web
        Audio 音频引擎。首次播放前浏览器需要用户手势来启动音频设备，点击播放即可。
      </div>
      <div className="welcome-grid">
        <button
          className="welcome-action"
          onClick={() => {
            newProject(false);
            setUI({ welcome: false });
          }}
        >
          <b>新建空工程</b>
          <span>从空白轨道开始，导入音频或编写 MIDI</span>
        </button>
        <button
          className="welcome-action"
          onClick={() => {
            setUI({ welcome: false, demoDialogOpen: true, view: 'arrange' });
          }}
        >
          <b>浏览示例工程库</b>
          <span>{DEMO_LIBRARY.length} 个不同风格的可编辑工程，立即试听或改编</span>
        </button>
      </div>
      <div>
        <div className="browser-section" style={{ paddingLeft: 0 }}>
          键盘快捷键
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 18px' }}>
          {shortcuts.map(([key, desc]) => (
            <div
              key={key}
              style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, padding: '3px 0' }}
            >
              <span style={{ color: 'var(--text-mute)' }}>{desc}</span>
              <kbd>{key}</kbd>
            </div>
          ))}
        </div>
      </div>
      <div className="note-box">
        提示：钢琴卷帘中按 <kbd>A W S E D F T G Y H U J K</kbd> 可实时演奏当前乐器；鼓机中的步进格支持滚轮调节力度。
      </div>
    </Modal>
  );
}
