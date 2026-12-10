// Rotary control for the mixer. Drag up/down (Shift = fine), arrow keys / PageUp / Home / End, double-click resets.
import { useRef, type KeyboardEvent, type PointerEvent } from 'react';

interface DialProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** value restored by double-click */
  def: number;
  fmt?: (v: number) => string;
  onChange: (v: number) => void;
  /** draw the value arc from the centre (EQ gain, pan) */
  bipolar?: boolean;
  disabled?: boolean;
  size?: number;
  /** double-click handler instead of onChange(def), e.g. to remove a parameter so the engine default applies */
  onReset?: () => void;
}

const A0 = -135, A1 = 135;

function point(c: number, r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [c + r * Math.sin(a), c - r * Math.cos(a)];
}

function arc(c: number, r: number, from: number, to: number): string {
  if (to - from < 0.5) return '';
  const [x0, y0] = point(c, r, from);
  const [x1, y1] = point(c, r, to);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export function Dial({ label, value, min, max, step = 0.01, def, fmt, onChange, bipolar, disabled, size = 28, onReset }: DialProps) {
  const drag = useRef<{ y: number; v: number } | null>(null);
  const clamp = (v: number) => Number(Math.max(min, Math.min(max, Math.round(v / step) * step)).toFixed(4));
  const f = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const ang = A0 + f * (A1 - A0);
  const zero = bipolar ? A0 + ((0 - min) / (max - min)) * (A1 - A0) : A0;
  const c = size / 2, r = size / 2 - 3;
  const [px, py] = point(c, r - 4, ang);
  const text = fmt ? fmt(value) : String(value);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    drag.current = { y: e.clientY, v: value };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dv = ((d.y - e.clientY) / (e.shiftKey ? 700 : 160)) * (max - min);
    const v = clamp(d.v + dv);
    if (v !== value) onChange(v);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const big = (max - min) / 10;
    const k = e.key;
    let v: number | null = null;
    if (k === 'ArrowUp' || k === 'ArrowRight') v = value + (e.shiftKey ? big : step);
    else if (k === 'ArrowDown' || k === 'ArrowLeft') v = value - (e.shiftKey ? big : step);
    else if (k === 'PageUp') v = value + big;
    else if (k === 'PageDown') v = value - big;
    else if (k === 'Home') v = min;
    else if (k === 'End') v = max;
    if (v === null) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(clamp(v));
  };

  return (
    <div
      className={`st-dial ${disabled ? 'off' : ''}`}
      role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={text} aria-disabled={disabled || undefined}
      title={`${label}: ${text} — drag up/down (Shift = fine), double-click to reset`}
      onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
      onKeyDown={key} onDoubleClick={() => { if (disabled) return; if (onReset) onReset(); else onChange(def); }}
    >
      <svg width={size} height={size} aria-hidden="true">
        <path d={arc(c, r, A0, A1)} className="st-dial-track" />
        <path d={arc(c, r, Math.min(zero, ang), Math.max(zero, ang))} className="st-dial-val" />
        <line x1={c} y1={c} x2={px} y2={py} className="st-dial-ptr" />
      </svg>
      <span className="st-dial-l">{label}</span>
      <output>{text}</output>
    </div>
  );
}
