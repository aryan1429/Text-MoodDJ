import { useState } from 'react';
import { PRESETS, type Preset } from '../lib/presets';

type Props = {
  busy: boolean;
  onPick: (p: Preset) => void;
};

const MOBILE_VISIBLE = 6;

export default function PresetChips({ busy, onPick }: Props) {
  const [more, setMore] = useState(false);
  return (
    <div>
      <h3 id="presets-title" className="eyebrow">
        Try an example
      </h3>
      <ul className="mt-3 flex flex-wrap gap-2" aria-labelledby="presets-title" id="preset-list">
        {PRESETS.map((p, i) => (
          <li key={p.label} className={i >= MOBILE_VISIBLE && !more ? 'hidden sm:block' : undefined}>
            <button
              type="button"
              className="chip"
              data-mood-scope={p.mood}
              aria-disabled={busy || undefined}
              aria-label={`Try example: ${p.text}`}
              title={p.text}
              onClick={() => {
                if (!busy) onPick(p);
              }}
            >
              <span className="dot" aria-hidden="true" />
              {p.label}
            </button>
          </li>
        ))}
        <li className="sm:hidden">
          <button
            type="button"
            className="chip"
            data-mood-scope="neutral"
            aria-expanded={more}
            aria-controls="preset-list"
            onClick={() => setMore((m) => !m)}
          >
            {more ? 'Fewer' : `More (${PRESETS.length - MOBILE_VISIBLE})`}
          </button>
        </li>
      </ul>
    </div>
  );
}
