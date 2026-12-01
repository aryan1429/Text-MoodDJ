import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { sliderKeyHandler } from './useSliderKeys';

type Props = {
  id: string;
  label: string;
  /** 0..1 */
  value: number;
  onChange: (v: number) => void;
  valueText: string;
};

const THUMB = 28;

/** Linear (horizontal) fader: role="slider"; click or drag anywhere on the track; keyboard as in Knob. */
export default function Fader({ id, label, value, onChange, valueText }: Props) {
  const [dragging, setDragging] = useState(false);
  const active = useRef(false);
  const v = Math.min(1, Math.max(0, value));

  const fromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const usable = Math.max(1, rect.width - THUMB);
    const next = (e.clientX - rect.left - THUMB / 2) / usable;
    onChange(Math.min(1, Math.max(0, Math.round(next * 100) / 100)));
  };

  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <span id={`${id}-label`} className="text-sm font-medium text-muted">
          {label}
        </span>
        <span className="metric text-xs text-fg" aria-hidden="true">
          {valueText}
        </span>
      </div>
      <div
        id={id}
        role="slider"
        tabIndex={0}
        aria-labelledby={`${id}-label`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(v * 100)}
        aria-valuetext={valueText}
        aria-orientation="horizontal"
        className="fader mt-1"
        data-dragging={dragging || undefined}
        style={{ '--v': v } as CSSProperties}
        onKeyDown={sliderKeyHandler({ value: v, min: 0, max: 1, step: 0.02, bigStep: 0.1, onChange })}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.focus();
          active.current = true;
          setDragging(true);
          fromPointer(e);
        }}
        onPointerMove={(e) => active.current && fromPointer(e)}
        onPointerUp={() => {
          active.current = false;
          setDragging(false);
        }}
        onPointerCancel={() => {
          active.current = false;
          setDragging(false);
        }}
      >
        <span className="fader-track" aria-hidden="true">
          <span className="fader-fill" />
        </span>
        <span className="fader-rail" aria-hidden="true">
          <span className="fader-thumb" />
        </span>
      </div>
    </div>
  );
}
