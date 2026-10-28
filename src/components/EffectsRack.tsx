import { useState } from 'react';
import { useDAW } from '../state/store';
import { EFFECTS, EFFECT_LIST, effectDefaultParams } from '../audio/effects';
import type { EffectInstance } from '../types';
import { makeEffect } from '../state/factory';
import { uid } from '../utils/misc';
import { ChevronLeft, ChevronRight, PlusIcon, PowerIcon, TrashIcon, CloseIcon } from './icons';
import { ParamSlider } from './ui';

interface CustomPreset {
  id: string;
  label: string;
  type: string;
  kind: string;
  params: Record<string, number>;
}

function loadFxPresets(): CustomPreset[] {
  try {
    return JSON.parse(localStorage.getItem('webdaw.fxPresets') ?? '[]') as CustomPreset[];
  } catch {
    return [];
  }
}

function EffectCard({
  effect,
  index,
  total,
  onMove,
  onRemove,
  onDuplicate
}: {
  effect: EffectInstance;
  index: number;
  total: number;
  onMove: (dir: number) => void;
  onRemove: () => void;
  onDuplicate: () => void;
}) {
  const updateProject = useDAW((s) => s.updateProject);
  const openMenu = useDAW((s) => s.openMenu);
  const target = useDAW((s) => s.ui.effectsTrackId);
  const [customPresets, setCustomPresets] = useState<CustomPreset[]>(loadFxPresets);
  const def = EFFECTS[effect.type];
  if (!def) return null;

  const patchParams = (params: Record<string, number>, coalesce?: string) => {
    updateProject((p) => {
      const list = target
        ? p.tracks.find((t) => t.id === target)?.effects
        : p.master.effects;
      const fx = list?.find((e) => e.id === effect.id);
      if (fx) Object.assign(fx.params, params);
    }, { coalesce });
  };

  return (
    <div className={`effect-card ${effect.enabled ? '' : 'bypassed'}`}>
      <div className="effect-card-head">
        <button
          className={`power-dot ${effect.enabled ? 'on' : ''}`}
          title={effect.enabled ? '旁通效果器' : '启用效果器'}
          onClick={() =>
            updateProject((p) => {
              const list = target ? p.tracks.find((t) => t.id === target)?.effects : p.master.effects;
              const fx = list?.find((e) => e.id === effect.id);
              if (fx) fx.enabled = !fx.enabled;
            })
          }
        >
          <PowerIcon size={10} />
        </button>
        <span className="effect-name" title={def.description}>
          {def.name}
        </span>
        <button
          className="icon-btn"
          style={{ width: 18, height: 18 }}
          onClick={() => onMove(-1)}
          disabled={index === 0}
          title="上移"
        >
          <ChevronLeft size={11} style={{ transform: 'rotate(90deg)' }} />
        </button>
        <button
          className="icon-btn"
          style={{ width: 18, height: 18 }}
          onClick={() => onMove(1)}
          disabled={index === total - 1}
          title="下移"
        >
          <ChevronRight size={11} style={{ transform: 'rotate(90deg)' }} />
        </button>
        <button
          className="icon-btn"
          style={{ width: 18, height: 18 }}
          onClick={onRemove}
          title="移除效果器"
        >
          <TrashIcon size={11} />
        </button>
      </div>
      <div className="effect-body">
        {def.params.map((param) =>
          param.options ? (
            <div className="param-row" key={param.key}>
              <div className="param-label">{param.label}</div>
              <select
                className="select-mini"
                style={{ flex: 1, height: 21 }}
                value={Math.round(effect.params[param.key] ?? param.default)}
                onChange={(e) => patchParams({ [param.key]: Number(e.target.value) })}
              >
                {param.options.map((o, i) => (
                  <option key={o} value={i}>
                    {o}
                  </option>
                ))}
              </select>
              <div className="param-value" />
            </div>
          ) : (
            <ParamSlider
              key={param.key}
              label={param.label}
              min={param.min}
              max={param.max}
              step={param.step}
              unit={param.unit}
              value={effect.params[param.key] ?? param.default}
              onChange={(v) => patchParams({ [param.key]: v }, `fx-${effect.id}-${param.key}`)}
            />
          )
        )}
      </div>
      <div className="effect-foot">
        <select
          className="effect-preset"
          value=""
          onChange={(e) => {
            const value = e.target.value;
            if (value.startsWith('user:')) {
              const preset = customPresets.find(
                (p) => p.label === value.slice(5) && p.type === effect.type
              );
              if (preset) patchParams(preset.params, `fx-${effect.id}-preset`);
              return;
            }
            const preset = def.presets.find((p) => p.name === value);
            if (preset) patchParams(preset.params, `fx-${effect.id}-preset`);
          }}
          title="预设"
        >
          <option value="">预设…</option>
          {def.presets.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
          {customPresets
            .filter((p) => p.type === effect.type)
            .map((p) => (
              <option key={p.id} value={`user:${p.label}`}>
                我的：{p.label}
              </option>
            ))}
        </select>
        <button
          className="mini-action"
          onClick={() => patchParams(effectDefaultParams(effect.type), `fx-${effect.id}-reset`)}
          title="重置为默认参数"
        >
          重置
        </button>
        <button
          className="mini-action"
          onClick={(e) => {
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            openMenu(rect.left, rect.bottom + 2, [
              {
                label: '保存为自定义预设',
                action: () => {
                  const name = window.prompt('预设名称', `${def.name} 预设`);
                  if (!name) return;
                  const preset: CustomPreset = {
                    id: uid('fxp'),
                    label: name.trim().slice(0, 30),
                    type: effect.type,
                    kind: 'effect',
                    params: { ...effect.params }
                  };
                  const arr = loadFxPresets().filter(
                    (p) => !(p.type === preset.type && p.label === preset.label)
                  );
                  arr.push(preset);
                  localStorage.setItem('webdaw.fxPresets', JSON.stringify(arr.slice(-40)));
                  setCustomPresets(arr.slice(-40));
                }
              },
              { label: '复制该效果器', action: onDuplicate }
            ]);
          }}
          title="更多"
        >
          ⋯
        </button>
      </div>
    </div>
  );
}

export function EffectsRack() {
  const project = useDAW((s) => s.project);
  const ui = useDAW((s) => s.ui);
  const setUI = useDAW((s) => s.setUI);
  const updateProject = useDAW((s) => s.updateProject);
  const openMenu = useDAW((s) => s.openMenu);
  const track = ui.effectsTrackId
    ? project.tracks.find((t) => t.id === ui.effectsTrackId) ?? null
    : null;
  const isMaster = ui.effectsTrackId === null;
  const effects = isMaster ? project.master.effects : track?.effects ?? [];
  const title = isMaster ? '主输出效果链' : `${track?.name ?? '轨道'} 效果链`;

  return (
    <aside className="effects-panel">
      <div className="effects-head">
        <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {title}
        </span>
        <button
          className="icon-btn"
          title="添加到效果链"
          onClick={(e) => {
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            openMenu(
              rect.left - 120,
              rect.bottom + 4,
              EFFECT_LIST.map((fx) => ({
                label: `${fx.name} · ${fx.category}`,
                action: () => {
                  updateProject((p) => {
                    if (isMaster) {
                      p.master.effects.push(makeEffect(fx.type));
                    } else if (track) {
                      const t = p.tracks.find((x) => x.id === track.id);
                      if (t && t.effects.length < 10) t.effects.push(makeEffect(fx.type));
                    }
                  });
                }
              }))
            );
          }}
        >
          <PlusIcon size={14} />
        </button>
        <button
          className="icon-btn"
          title="关闭效果器面板"
          onClick={() => setUI({ showEffects: false })}
        >
          <CloseIcon size={13} />
        </button>
      </div>
      <div className="effects-body">
        {effects.length === 0 && (
          <div className="note-box">
            还没有效果器。点击右上角 + 添加 EQ、压缩、混响、延迟等，效果会立即作用于实时音频。
          </div>
        )}
        {effects.map((fx, index) => (
          <EffectCard
            key={fx.id}
            effect={fx}
            index={index}
            total={effects.length}
            onMove={(dir) => {
              updateProject((p) => {
                const list = isMaster ? p.master.effects : p.tracks.find((t) => t.id === track?.id)?.effects;
                if (!list) return;
                const i = list.findIndex((e) => e.id === fx.id);
                const j = i + dir;
                if (i < 0 || j < 0 || j >= list.length) return;
                const [item] = list.splice(i, 1);
                list.splice(j, 0, item);
              });
            }}
            onRemove={() => {
              updateProject((p) => {
                if (isMaster) p.master.effects = p.master.effects.filter((e) => e.id !== fx.id);
                else if (track) {
                  const t = p.tracks.find((x) => x.id === track.id);
                  if (t) t.effects = t.effects.filter((e) => e.id !== fx.id);
                }
              });
            }}
            onDuplicate={() => {
              updateProject((p) => {
                const list = isMaster
                  ? p.master.effects
                  : p.tracks.find((t) => t.id === track?.id)?.effects;
                if (!list) return;
                const i = list.findIndex((e) => e.id === fx.id);
                if (i < 0) return;
                list.splice(i + 1, 0, {
                  ...fx,
                  id: uid('fx'),
                  params: { ...fx.params }
                });
              });
            }}
          />
        ))}
        <div style={{ marginTop: 'auto' }}>
          <div className="browser-section" style={{ paddingLeft: 2 }}>
            效果链信号流
          </div>
          <div className="note-box" style={{ fontSize: 10 }}>
            输入 → EQ → 压缩 → 空间/调制 → 声像 → 推子 → {isMaster ? '限制器 → 音频输出' : '主输出'}
            <br />
            顺序可在每个效果器上方的箭头中调整，参数修改会实时生效。
          </div>
          {!isMaster && (
            <button
              className="btn small"
              style={{ width: '100%', marginTop: 6 }}
              onClick={() => setUI({ effectsTrackId: null })}
            >
              切换到主输出效果链
            </button>
          )}
          {isMaster && project.tracks.length > 0 && (
            <button
              className="btn small"
              style={{ width: '100%', marginTop: 6 }}
              onClick={() => setUI({ effectsTrackId: project.tracks[0].id })}
            >
              切换到 {project.tracks[0].name} 效果链
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}


