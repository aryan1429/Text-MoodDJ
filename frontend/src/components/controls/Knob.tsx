import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { sliderKeyHandler } from './useSliderKeys';

type Props = {
  id: string;
  label: string;
  /** 0..1 */
  value: number;
  onChange: (v: number) => void;
  /** Spoken and shown value, e.g. "2.4 kHz". */
  valueText: string;
  /** Short description for screen readers (aria-describedby). */
  hint?: string;
  /** Double-click resets to this value. */
  defaultValue?: number;
};

const SWEEP = 270;
const R = 27;
const CIRC = 2 * Math.PI * R;
const ARC = (CIRC * SWEEP) / 360;

/**
 * Rotary knob: role="slider", drag vertically (Shift = fine), arrows / PageUp /
 * PageDown / Home / End on the keyboard, double-click to reset. The cap and
 * value arc settle with a spring curve unless reduced motion is on.
 */
export default function Knob({ id, label, value, onChange, valueText, hint, defaultValue }: Props) {
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ y: number; v: number } | null>(null);
  const v = Math.min(1, Math.max(0, value));

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    drag.current = { y: e.clientY, v };
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const range = e.shiftKey ? 800 : 200;
    const next = drag.current.v + (drag.current.y - e.clientY) / range;
    onChange(Math.min(1, Math.max(0, Math.round(next * 1000) / 1000)));
  };
  const end = () => {
    drag.current = null;
    setDragging(false);
  };

  const style = { '--knob-rot': `${-SWEEP / 2 + v * SWEEP}deg` } as CSSProperties;
  const hintId = hint ? `${id}-hint` : undefined;

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div
        id={id}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(v * 100)}
        aria-valuetext={valueText}
        aria-describedby={hintId}
        aria-orientation="vertical"
        className="knob"
        data-dragging={dragging || undefined}
        style={style}
        onKeyDown={sliderKeyHandler({ value: v, min: 0, max: 1, step: 0.02, bigStep: 0.1, onChange })}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={end}
        onPointerCancel={end}
        onDoubleClick={() => defaultValue !== undefined && onChange(defaultValue)}
      >
        <svg className="knob-ring" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
          <circle
            className="knob-track"
            cx="32"
            cy="32"
            r={R}
            strokeDasharray={`${ARC} ${CIRC}`}
            transform={`rotate(${90 + (360 - SWEEP) / 2} 32 32)`}
          />
          <circle
            className="knob-value"
            cx="32"
            cy="32"
            r={R}
            strokeDasharray={`${ARC} ${CIRC}`}
            strokeDashoffset={ARC * (1 - v)}
            transform={`rotate(${90 + (360 - SWEEP) / 2} 32 32)`}
          />
        </svg>
        <span className="knob-cap" aria-hidden="true" />
      </div>
      <span className="text-sm font-medium text-muted" aria-hidden="true">
        {label}
      </span>
      <span className="metric text-xs text-fg" aria-hidden="true">
        {valueText}
      </span>
      {hint && (
        <span id={hintId} className="sr-only">
          {hint}
        </span>
      )}
    </div>
  );
}
