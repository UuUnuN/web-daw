import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { clamp } from '../utils/misc';
import { CloseIcon } from './icons';

export function ParamSlider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (v: number) => void;
  display?: (v: number) => string;
  title?: string;
}) {
  const { label, value, min, max, step, unit, onChange } = props;
  const shown = props.display
    ? props.display(value)
    : `${value >= 100 || step >= 1 ? Math.round(value) : value.toFixed(step < 0.01 ? 3 : 2)}${
        unit ?? ''
      }`;
  return (
    <div className="param-row">
      <div className="param-label" title={props.title ?? label}>
        {label}
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
      <div className="param-value mono">{shown}</div>
    </div>
  );
}

export function Knob(props: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  size?: number;
  title?: string;
}) {
  const { value, onChange, min = -1, max = 1, size = 30 } = props;
  const drag = useRef<{ y: number; v: number } | null>(null);
  const norm = (value - min) / (max - min);
  const rot = -135 + norm * 270;
  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    drag.current = { y: e.clientY, v: value };
    const move = (ev: PointerEvent) => {
      if (!drag.current) return;
      const delta = (drag.current.y - ev.clientY) / 80;
      onChange(clamp(drag.current.v + delta * (max - min), min, max));
    };
    const up = () => {
      drag.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div
      className="pan-knob"
      style={{ width: size, height: size, ['--rot' as string]: `${rot}deg` } as CSSProperties}
      onPointerDown={onPointerDown}
      onDoubleClick={() => onChange((min + max) / 2)}
      title={props.title ?? '拖动调整，双击居中'}
    />
  );
}

export function Modal(props: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  width?: number;
}) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') props.onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [props]);
  return (
    <div
      className="dialog-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div className="dialog" style={props.width ? { width: props.width } : undefined}>
        <div className="dialog-head">
          <h2>{props.title}</h2>
          <button className="icon-btn" onClick={props.onClose} title="关闭">
            <CloseIcon />
          </button>
        </div>
        <div className="dialog-body">{props.children}</div>
        {props.footer && <div className="dialog-foot">{props.footer}</div>}
      </div>
    </div>
  );
}

export function ToggleButton(props: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  return (
    <button
      className={`btn small ${props.active ? 'primary' : ''} ${props.className ?? ''}`}
      onClick={props.onClick}
      title={props.title}
    >
      {props.children}
    </button>
  );
}
