import { TEMPO_MAX, TEMPO_MIN } from '../../../shared/constants';
import { sliderKeyHandler } from './useSliderKeys';

type Props = {
  bpm: number;
  /** The analysed tempo (nudges are relative to it). */
  baseBpm: number;
  onChange: (bpm: number) => void;
};

const NUDGE = 2;

/** Tempo readout as a keyboard slider (±1, PageUp/Down ±10) flanked by ±2 BPM nudge buttons. */
export default function BpmControl({ bpm, baseBpm, onChange }: Props) {
  const offset = bpm - baseBpm;
  return (
    <div className="min-w-0">
      <span id="bpm-label" className="text-sm font-medium text-muted">
        Tempo
      </span>
      <div className="mt-1 flex items-center gap-1">
        <button
          type="button"
          className="btn btn-ghost h-11 w-11 min-w-[44px] px-0 text-lg"
          aria-label={`Slower: ${NUDGE} BPM down`}
          aria-disabled={bpm <= TEMPO_MIN || undefined}
          onClick={() => bpm > TEMPO_MIN && onChange(bpm - NUDGE)}
        >
          <span aria-hidden="true">−</span>
        </button>
        <div
          role="slider"
          tabIndex={0}
          aria-labelledby="bpm-label"
          aria-valuemin={TEMPO_MIN}
          aria-valuemax={TEMPO_MAX}
          aria-valuenow={bpm}
          aria-valuetext={`${bpm} BPM${offset ? `, ${offset > 0 ? '+' : ''}${offset} from ${baseBpm}` : ''}`}
          className="bpm-readout"
          onKeyDown={sliderKeyHandler({ value: bpm, min: TEMPO_MIN, max: TEMPO_MAX, step: 1, bigStep: 10, onChange })}
        >
          <span className="metric text-xl font-semibold text-fg">{bpm}</span>
          <span className="metric text-[0.6875rem] text-muted">{offset ? `${offset > 0 ? '+' : ''}${offset}` : 'BPM'}</span>
        </div>
        <button
          type="button"
          className="btn btn-ghost h-11 w-11 min-w-[44px] px-0 text-lg"
          aria-label={`Faster: ${NUDGE} BPM up`}
          aria-disabled={bpm >= TEMPO_MAX || undefined}
          onClick={() => bpm < TEMPO_MAX && onChange(bpm + NUDGE)}
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>
      {offset !== 0 && (
        <button type="button" className="btn btn-text -ml-2 mt-1 min-h-[44px] text-xs" onClick={() => onChange(baseBpm)}>
          Reset to {baseBpm}
        </button>
      )}
    </div>
  );
}
