import { useEffect, useState } from 'react';
import { useDAW } from './state/store';
import { engine } from './audio/engine';
import { midiManager } from './midi/devices';
import { liveNote } from './midi/live';
import type { Project } from './types';
import { TopBar } from './components/TopBar';
import { BrowserPanel } from './components/BrowserPanel';
import { StatusBar } from './components/StatusBar';
import { Arrangement } from './components/Arrangement';
import { PianoRoll } from './components/PianoRoll';
import { Mixer } from './components/Mixer';
import { DrumMachine } from './components/DrumMachine';
import { AudioEditor } from './components/AudioEditor';
import { InstrumentPanel } from './components/InstrumentPanel';
import { DemoDialog, ExportDialog, HelpDialog, MidiDialog, OpenDialog } from './components/Dialogs';
import { Toasts } from './components/Toasts';
import { ContextMenu } from './components/ContextMenu';
import { AudioIcon, DrumIcon, KeyboardIcon, MixerIcon, PianoIcon, WaveIcon } from './components/icons';
import type { ViewMode } from './state/store';

const VIEWS: { id: ViewMode; label: string; icon: React.ReactNode; key: string }[] = [
  { id: 'arrange', label: '编曲', icon: <MusicIcon />, key: 'F1' },
  { id: 'piano', label: '钢琴卷帘', icon: <PianoIcon />, key: 'F2' },
  { id: 'mixer', label: '混音台', icon: <MixerIcon />, key: 'F3' },
  { id: 'drums', label: '鼓机', icon: <DrumIcon />, key: 'F4' },
  { id: 'audio', label: '音频编辑', icon: <WaveIcon />, key: 'F5' },
  { id: 'instrument', label: '乐器', icon: <KeyboardIcon />, key: 'F6' }
];

function MusicIcon() {
  return <AudioIcon size={13} />;
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export default function App() {
  const ready = useDAW((s) => s.ready);
  const ui = useDAW((s) => s.ui);
  const setUI = useDAW((s) => s.setUI);
  const [engineReady, setEngineReady] = useState(false);

  /* initial load */
  useEffect(() => {
    useDAW.getState().initApp();
  }, []);

  /* project -> engine sync (throttled to animation frame) */
  useEffect(() => {
    let raf = 0;
    let pending: Project | null = null;
    const flush = () => {
      raf = 0;
      if (pending) engine.setProject(pending);
      pending = null;
    };
    const unsub = useDAW.subscribe((s, prev) => {
      if (s.project !== prev.project) {
        pending = s.project;
        if (!raf) raf = requestAnimationFrame(flush);
      }
    });
    engine.setProject(useDAW.getState().project);
    return () => {
      unsub();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    engine.setMetronome(ui.metronome, ui.metronomeVolume);
  }, [ui.metronome, ui.metronomeVolume]);

  /* auto-save */
  useEffect(() => {
    const id = window.setInterval(() => {
      const s = useDAW.getState();
      if (s.ready && s.dirty && !s.saving) s.saveProject(true);
    }, 15000);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        const s = useDAW.getState();
        if (s.ready && s.dirty && !s.saving) s.saveProject(true);
      }
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const s = useDAW.getState();
      if (s.dirty) {
        s.saveProject(true);
        e.preventDefault();
        e.returnValue = '';
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, []);

  /* global MIDI input */
  useEffect(() => {
    const unsub = midiManager.onNote((pitch, velocity, on) => {
      const state = useDAW.getState();
      const armed = state.project.tracks.find((t) => t.armed && t.type !== 'audio');
      const selected = state.project.tracks.find(
        (t) => t.id === state.ui.selectedTrackId && t.type !== 'audio'
      );
      const target = armed ?? selected;
      if (!target) return;
      if (on) {
        engine.previewNote(target.id, pitch, velocity, 0.9);
        liveNote(target.id, pitch, velocity, true, engine.position());
      } else {
        liveNote(target.id, pitch, 0, false, engine.position());
      }
    });
    return unsub;
  }, []);

  /* mark engine ready for the status hint */
  useEffect(() => {
    const unsub = engine.subscribe(() => setEngineReady(engine.initialized));
    return unsub;
  }, []);

  /* keyboard shortcuts */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const state = useDAW.getState();
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.key === 'F1' || e.key === 'F2' || e.key === 'F3' || e.key === 'F4' || e.key === 'F5' || e.key === 'F6') {
        e.preventDefault();
        const view = VIEWS.find((v) => v.key === e.key);
        if (view) state.setUI({ view: view.id });
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (engine.recording) useDAW.getState().stopRecording();
        engine.toggle();
        return;
      }
      if (mod && key === 's') {
        e.preventDefault();
        state.saveProject(false);
        return;
      }
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) state.redo();
        else state.undo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        state.redo();
        return;
      }
      if (mod && key === 'c') {
        if (state.ui.view === 'piano') {
          e.preventDefault();
          const clip = state.project.tracks
            .flatMap((t) => t.clips)
            .find((c) => c.id === state.ui.editingClipId);
          if (clip && clip.kind === 'midi') {
            state.copyNotes(clip.notes.filter((n) => state.ui.selectedNoteIds.includes(n.id)));
          }
        } else {
          e.preventDefault();
          state.copyClips(state.ui.selectedClipIds);
        }
        return;
      }
      if (mod && key === 'v') {
        if (state.ui.view === 'piano') {
          e.preventDefault();
          const clip = state.project.tracks
            .flatMap((t) => t.clips)
            .find((c) => c.id === state.ui.editingClipId);
          if (clip && clip.kind === 'midi') {
            const spb = 60 / state.project.bpm;
            const at = Math.max(0, engine.position() - clip.start + clip.offset);
            state.pasteNotes(clip.id, at);
            void spb;
          }
        } else {
          e.preventDefault();
          state.pasteClips();
        }
        return;
      }
      if (mod && key === 'a') {
        e.preventDefault();
        if (state.ui.view === 'piano') {
          const clip = state.project.tracks
            .flatMap((t) => t.clips)
            .find((c) => c.id === state.ui.editingClipId);
          if (clip && clip.kind === 'midi') {
            state.setUI({ selectedNoteIds: clip.notes.map((n) => n.id) });
          }
        } else {
          state.selectAllClips();
        }
        return;
      }
      if (mod && key === 'd') {
        e.preventDefault();
        if (state.ui.view === 'piano') {
          const clip = state.project.tracks
            .flatMap((t) => t.clips)
            .find((c) => c.id === state.ui.editingClipId);
          if (clip && clip.kind === 'midi') {
            const notes = clip.notes.filter((n) => state.ui.selectedNoteIds.includes(n.id));
            if (notes.length) {
              const bar = (state.project.timeSigNum * 4) / Math.max(1, state.project.timeSigDen);
              const ids: string[] = [];
              state.updateProject((p) => {
                for (const t of p.tracks) {
                  const c = t.clips.find((z) => z.id === clip.id);
                  if (c && c.kind === 'midi') {
                    for (const n of notes) {
                      const copy = { ...n, id: `n_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, start: n.start + bar };
                      c.notes.push(copy);
                      ids.push(copy.id);
                    }
                  }
                }
              });
              state.setUI({ selectedNoteIds: ids });
            }
          }
        } else if (state.ui.selectedClipIds.length) {
          state.duplicateClips(state.ui.selectedClipIds);
        }
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (state.ui.view === 'piano') {
          const clip = state.project.tracks
            .flatMap((t) => t.clips)
            .find((c) => c.id === state.ui.editingClipId);
          if (clip && clip.kind === 'midi' && state.ui.selectedNoteIds.length) {
            state.updateProject((p) => {
              for (const t of p.tracks) {
                const c = t.clips.find((z) => z.id === clip.id);
                if (c && c.kind === 'midi') {
                  c.notes = c.notes.filter((n) => !state.ui.selectedNoteIds.includes(n.id));
                }
              }
            });
            state.setUI({ selectedNoteIds: [] });
          }
        } else if (state.ui.selectedClipIds.length) {
          state.deleteClips(state.ui.selectedClipIds);
        }
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        engine.seek(0);
      }
      if (e.key === 'End') {
        e.preventDefault();
        engine.seek(
          state.project.lengthBars *
            ((state.project.timeSigNum * 4) / Math.max(1, state.project.timeSigDen))
        );
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const renderView = () => {
    switch (ui.view) {
      case 'piano':
        return <PianoRoll />;
      case 'mixer':
        return <Mixer />;
      case 'drums':
        return <DrumMachine />;
      case 'audio':
        return <AudioEditor />;
      case 'instrument':
        return <InstrumentPanel />;
      default:
        return <Arrangement />;
    }
  };

  return (
    <div className="app">
      <TopBar />
      <div className="main">
        <BrowserPanel />
        <div className="workspace">
          <div className="view-tabs">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                className={`view-tab ${ui.view === v.id ? 'active' : ''}`}
                onClick={() => setUI({ view: v.id })}
                title={`${v.label}（${v.key}）`}
              >
                {v.icon}
                {v.label}
              </button>
            ))}
            <div className="spacer" />
            <span className="toolbar-label optional">
              {engineReady ? '音频设备已连接' : '点击播放以启用音频设备'}
            </span>
            <button
              className={`btn small ${ui.followPlayhead ? 'primary' : ''}`}
              onClick={() => setUI({ followPlayhead: !ui.followPlayhead })}
              title="播放时自动滚动跟随播放头"
            >
              跟随播放头
            </button>
          </div>
          <div className="view-body">{ready ? renderView() : <div className="pr-empty">正在加载工程…</div>}</div>
        </div>
      </div>
      <StatusBar />
      {ui.demoDialogOpen && <DemoDialog />}
      {ui.exportDialogOpen && <ExportDialog />}
      {ui.openDialogOpen && <OpenDialog />}
      {ui.midiDialogOpen && <MidiDialog />}
      {ui.welcome && <HelpDialog />}
      <Toasts />
      <ContextMenu />
    </div>
  );
}
