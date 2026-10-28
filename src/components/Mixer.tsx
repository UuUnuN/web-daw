import { useMemo, useRef } from 'react';
import { useDAW } from '../state/store';
import { engine } from '../audio/engine';
import { usePeak } from '../hooks/useEngine';
import { EFFECT_LIST, EFFECTS } from '../audio/effects';
import { makeEffect } from '../state/factory';
import { clamp, gainToDb } from '../utils/misc';
import type { Track } from '../types';
import { EffectsRack } from './EffectsRack';
import { HeadphonesIcon, PlusIcon, SlidersIcon } from './icons';
import { Knob } from './ui';

function dbPct(gain: number): number {
  const db = gainToDb(Math.max(gain, 0.00001));
  return clamp(((db + 60) / 60) * 100, 0, 100);
}

function ChannelStrip({
  track,
  isMaster,
  selected
}: {
  track: Track | null;
  isMaster: boolean;
  selected: boolean;
}) {
  const project = useDAW((s) => s.project);
  const setUI = useDAW((s) => s.setUI);
  const updateProject = useDAW((s) => s.updateProject);
  const openMenu = useDAW((s) => s.openMenu);
  const faderRef = useRef<HTMLDivElement>(null);
  const volume = isMaster ? project.master.volume : track?.volume ?? 0.8;
  const maxGain = isMaster ? 1.5 : 1.4;
  const peak = usePeak(() => (isMaster ? engine.getMasterPeak() : engine.getTrackPeak(track?.id ?? '')));
  const norm = Math.pow(clamp(volume / maxGain, 0, 1), 1 / 2.2);
  const effects = isMaster ? project.master.effects : track?.effects ?? [];
  const name = isMaster ? 'MASTER' : track?.name ?? '';
  const color = isMaster ? '#4da3ff' : track?.color ?? '#4da3ff';
  const db = gainToDb(Math.max(peak, 0.00001));
  const showPeak = peak > 0.0005;
  const targetId = isMaster ? null : track?.id ?? null;

  const setGain = (gain: number) => {
    if (isMaster) {
      updateProject((p) => {
        p.master.volume = gain;
      }, { coalesce: 'master-fader' });
    } else if (track) {
      updateProject((p) => {
        const t = p.tracks.find((x) => x.id === track.id);
        if (t) t.volume = gain;
      }, { coalesce: `fader-${track.id}` });
    }
  };

  const onFaderDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const el = faderRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const apply = (clientY: number) => {
      const n = clamp(1 - (clientY - rect.top) / rect.height, 0, 1);
      setGain(Math.pow(n, 2.2) * maxGain);
    };
    apply(e.clientY);
    const move = (ev: PointerEvent) => apply(ev.clientY);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const addEffectMenu = (e: React.MouseEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    openMenu(
      Math.max(8, rect.left - 150),
      rect.bottom + 4,
      EFFECT_LIST.map((fx) => ({
        label: `${fx.name} · ${fx.category}`,
        action: () => {
          updateProject((p) => {
            if (isMaster) p.master.effects.push(makeEffect(fx.type));
            else if (track) {
              const t = p.tracks.find((x) => x.id === track.id);
              if (t && t.effects.length < 10) t.effects.push(makeEffect(fx.type));
            }
          });
          setUI({ showEffects: true, effectsTrackId: targetId });
        }
      }))
    );
  };

  return (
    <div
      className={`channel ${isMaster ? 'master' : ''} ${selected ? 'selected' : ''}`}
      onPointerDown={() => {
        if (track) setUI({ selectedTrackId: track.id });
      }}
    >
      <div className="channel-color" style={{ background: color }} />
      <div className="channel-head">
        <div
          className="channel-name"
          style={{ color: isMaster ? '#9fe8ff' : undefined }}
          onDoubleClick={() => {
            if (!track) return;
            const value = window.prompt('通道名称', track.name);
            if (value && value.trim()) {
              updateProject((p) => {
                const t = p.tracks.find((x) => x.id === track.id);
                if (t) t.name = value.trim().slice(0, 40);
              });
            }
          }}
          title={isMaster ? '主输出通道' : '双击重命名'}
        >
          {name}
        </div>
        {isMaster ? (
          <div className="midi-status" style={{ marginTop: 3 }}>
            <HeadphonesIcon size={10} />
            主输出
          </div>
        ) : (
          <select
            className="channel-route"
            value={track?.output ?? 'master'}
            onChange={(e) =>
              updateProject((p) => {
                const t = p.tracks.find((x) => x.id === track?.id);
                if (t) t.output = e.target.value === 'none' ? 'none' : 'master';
              })
            }
            title="输出路由"
          >
            <option value="master">→ Master</option>
            <option value="none">不输出</option>
          </select>
        )}
      </div>

      <div className="fx-slots">
        {effects.slice(0, 4).map((fx) => (
          <button
            key={fx.id}
            className={`fx-chip ${fx.enabled ? '' : 'disabled'}`}
            onClick={() => setUI({ showEffects: true, effectsTrackId: targetId })}
            title={`${EFFECTS[fx.type]?.name ?? fx.type} · 点击编辑`}
          >
            <span>{EFFECTS[fx.type]?.short ?? fx.type}</span>
            <span
              style={{ color: fx.enabled ? 'var(--accent-2)' : 'var(--text-mute)', fontSize: 8 }}
              onClick={(e) => {
                e.stopPropagation();
                updateProject((p) => {
                  const list = isMaster
                    ? p.master.effects
                    : p.tracks.find((x) => x.id === track?.id)?.effects;
                  const item = list?.find((x) => x.id === fx.id);
                  if (item) item.enabled = !item.enabled;
                });
              }}
            >
              ●
            </span>
          </button>
        ))}
        {effects.length > 4 && (
          <button
            className="fx-chip"
            onClick={() => setUI({ showEffects: true, effectsTrackId: targetId })}
          >
            +{effects.length - 4} 个…
          </button>
        )}
        <button className="fx-add" onClick={addEffectMenu} title="插入效果器">
          + FX
        </button>
      </div>

      {!isMaster && (
        <div className="channel-pan">
          <div>
            <Knob
              value={track?.pan ?? 0}
              onChange={(v) =>
                updateProject((p) => {
                  const t = p.tracks.find((x) => x.id === track?.id);
                  if (t) t.pan = v;
                }, { coalesce: `pan-knob-${track?.id}` })
              }
              size={28}
              title="声像（拖动，双击居中）"
            />
            <div className="pan-value mono">
              {(track?.pan ?? 0) === 0
                ? 'C'
                : (track?.pan ?? 0) < 0
                  ? `L${Math.round(Math.abs(track?.pan ?? 0) * 100)}`
                  : `R${Math.round((track?.pan ?? 0) * 100)}`}
            </div>
          </div>
        </div>
      )}

      <div className="fader-area" style={{ marginTop: isMaster ? 10 : 0 }}>
        <div
          className="fader"
          ref={faderRef}
          onPointerDown={onFaderDown}
          onDoubleClick={() => setGain(isMaster ? 0.85 : 0.8)}
          title={`音量 ${gainToDb(volume).toFixed(1)} dB（双击恢复 0dB 附近）`}
        >
          <div className="fader-track" />
          <div className="fader-fill" style={{ height: `${norm * 100}%` }} />
          <div className="fader-cap" style={{ top: `calc(${(1 - norm) * 100}% - 7px)` }} />
        </div>
        <div className="meter-v" title="峰值电平">
          <div className="meter-v-fill" style={{ height: `${dbPct(peak)}%` }} />
          {showPeak && (
            <div className="meter-peak" style={{ bottom: `${dbPct(peak)}%` }} />
          )}
        </div>
      </div>

      <div className="channel-db mono">
        {gainToDb(volume).toFixed(1)} dB · {showPeak ? `${db.toFixed(1)}` : '-∞'}
      </div>

      {!isMaster && (
        <div className="channel-buttons">
          <button
            className={`ch-b ${track?.mute ? 'on-mute' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              updateProject((p) => {
                const t = p.tracks.find((x) => x.id === track?.id);
                if (t) t.mute = !t.mute;
              });
            }}
            title="静音"
          >
            M
          </button>
          <button
            className={`ch-b ${track?.solo ? 'on-solo' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              updateProject((p) => {
                const t = p.tracks.find((x) => x.id === track?.id);
                if (t) t.solo = !t.solo;
              });
            }}
            title="独奏"
          >
            S
          </button>
        </div>
      )}
      {isMaster && (
        <div className="channel-buttons">
          <div className="ch-b" style={{ display: 'grid', placeItems: 'center', fontSize: 7.5 }}>
            LIMIT
          </div>
        </div>
      )}
    </div>
  );
}

export function Mixer() {
  const project = useDAW((s) => s.project);
  const ui = useDAW((s) => s.ui);
  const setUI = useDAW((s) => s.setUI);
  const addTrack = useDAW((s) => s.addTrack);
  const tracks = useMemo(() => project.tracks, [project.tracks]);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div className="arrange-toolbar">
        <span className="toolbar-label" style={{ color: 'var(--text-dim)', fontWeight: 600 }}>
          混音台
        </span>
        <span className="toolbar-label optional">所有通道已接入实时音频图 · 推子/声像/效果器实时生效</span>
        <div className="spacer" />
        <button className="btn small" onClick={() => addTrack('audio', { name: '音频轨' })}>
          <PlusIcon size={11} />
          音频轨
        </button>
        <button className="btn small" onClick={() => addTrack('instrument', { name: '乐器轨', instrument: 'piano' })}>
          <PlusIcon size={11} />
          乐器轨
        </button>
        <button className="btn small" onClick={() => addTrack('drum', { name: '鼓组轨', instrument: 'drums' })}>
          <PlusIcon size={11} />
          鼓组轨
        </button>
        <div className="toolbar-sep" />
        <button
          className={`btn small ${ui.showEffects ? 'primary' : ''}`}
          onClick={() =>
            setUI({
              showEffects: !ui.showEffects,
              effectsTrackId: ui.effectsTrackId ?? project.tracks[0]?.id ?? null
            })
          }
        >
          <SlidersIcon size={12} />
          效果器面板
        </button>
      </div>
      <div className="mixer">
        <div className="mixer-scroll">
          {tracks.length === 0 && (
            <div className="mixer-empty" style={{ width: '100%' }}>
              还没有轨道。点击右上角创建轨道后，每个轨道都会自动获得独立混音通道。
            </div>
          )}
          {tracks.map((track) => (
            <ChannelStrip
              key={track.id}
              track={track}
              isMaster={false}
              selected={ui.selectedTrackId === track.id}
            />
          ))}
          <div style={{ flex: '0 0 4px' }} />
        </div>
        <div style={{ padding: '12px 12px 12px 4px', display: 'flex' }}>
          <ChannelStrip track={null} isMaster selected={false} />
        </div>
        {ui.showEffects && <EffectsRack />}
      </div>
    </div>
  );
}
