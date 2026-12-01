import type { KeyboardEvent } from 'react';

type Options = {
  value: number;
  min: number;
  max: number;
  step: number;
  /** PageUp / PageDown step. */
  bigStep: number;
  onChange: (v: number) => void;
};

/**
 * WAI-ARIA slider keyboard model: arrows step, PageUp/PageDown step big,
 * Home/End jump to the ends. Returns a keydown handler.
 */
export function sliderKeyHandler({ value, min, max, step, bigStep, onChange }: Options) {
  return (e: KeyboardEvent<HTMLElement>) => {
    let next: number | null = null;
    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        next = value + step;
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        next = value - step;
        break;
      case 'PageUp':
        next = value + bigStep;
        break;
      case 'PageDown':
        next = value - bigStep;
        break;
      case 'Home':
        next = min;
        break;
      case 'End':
        next = max;
        break;
      default:
        return;
    }
    e.preventDefault();
    const clamped = Math.min(max, Math.max(min, next));
    // Snap to the step grid so repeated presses don't accumulate float error.
    onChange(Math.round(clamped / step) * step);
  };
}
