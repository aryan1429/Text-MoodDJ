import type { CSSProperties } from 'react';
import { energyWord, valenceWord } from '../../shared/music';
import type { AnalyzeMoodResponse } from '../api';
import { PRESET_SOUNDS } from '../audio/presets';
import type { Pipeline } from '../hooks/useMoodDj';
import StageTrail from './StageTrail';

type Props = { result: AnalyzeMoodResponse };
type TelemetryProps = Props & {
  /** The result came from a shared mix link (no request timings to show). */
  shared?: boolean;
  /** Server-sent stages of the request that produced this result. */
  pipeline?: Pipeline | null;
  /** The stream is still delivering stages (track lookup). */
  streaming?: boolean;
};

const fmt = (v: number) => v.toFixed(2);

/** Valence is bipolar around 0.5: the fill grows left (negative) or right (positive) from the centre. */
function ValenceMeter({ value }: { value: number }) {
  const neg = Math.max(0, 0.5 - value) * 2;
  const pos = Math.max(0, value - 0.5) * 2;
  const word = valenceWord(value);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-muted">Valence</span>
        <span className="text-sm text-fg" aria-hidden="true">
          <span className="metric">{fmt(value)}</span> · {word}
        </span>
      </div>
      <div
        className="meter meter--bipolar mt-1.5"
        role="meter"
        aria-label="Valence"
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={value}
        aria-valuetext={`Valence ${fmt(value)}, ${word}`}
        style={{ '--neg': neg, '--pos': pos } as CSSProperties}
      >
        <span className="meter-neg" />
        <span className="meter-pos" />
      </div>
      <div className="meta mt-1 flex justify-between" aria-hidden="true">
        <span>negative</span>
        <span>positive</span>
      </div>
    </div>
  );
}

function EnergyMeter({ value }: { value: number }) {
  const word = energyWord(value).replace('-energy', '');
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-muted">Energy</span>
        <span className="text-sm text-fg" aria-hidden="true">
          <span className="metric">{fmt(value)}</span> · {word}
        </span>
      </div>
      <div
        className="meter mt-1.5"
        role="meter"
        aria-label="Energy"
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={value}
        aria-valuetext={`Energy ${fmt(value)}, ${word}`}
        style={{ '--v': value } as CSSProperties}
      >
        <span className="meter-fill" />
      </div>
    </div>
  );
}

export function EngineBadge({ result }: Props) {
  const llm = result.engine === 'groq-llm';
  return (
    <span className={`badge ${llm ? 'badge--llm' : ''}`} title={result.model ? `Model: ${result.model}` : 'Deterministic lexicon engine'}>
      <span className="sr-only">Engine: </span>
      {llm ? 'Groq LLM' : 'Heuristic'}
    </span>
  );
}

/**
 * Live Mood Telemetry: what the engine read from the text and the musical
 * parameters it derived, in tabular mono so numbers don't jitter between runs.
 */
export default function Telemetry({ result, shared = false, pipeline = null, streaming = false }: TelemetryProps) {
  return (
    <section aria-labelledby="telemetry-title" className="rounded-md border border-line bg-s1 p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 id="telemetry-title" className="eyebrow leading-snug">
          Mood telemetry
        </h3>
        <EngineBadge result={result} />
      </div>

      <div className="mt-4 grid gap-4">
        <ValenceMeter value={result.valence} />
        <EnergyMeter value={result.energy} />
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-2">
        {[
          ['Tempo', `${result.tempo_bpm}`, 'BPM'],
          ['Key', result.key_scale.split(' ')[0], result.key_scale.split(' ')[1]],
          ['Preset', PRESET_SOUNDS[result.synth_preset].label, result.synth_preset],
        ].map(([k, v, sub]) => (
          <div key={k} className="min-w-0 rounded-sm bg-s2 px-2.5 py-2">
            <dt className="eyebrow text-[0.6875rem]">{k}</dt>
            {k === 'Preset' ? (
              // Preset names are words, not numbers: wrap them instead of truncating ("Dark d…").
              <dd className="mt-1.5 text-sm font-semibold leading-tight text-fg [overflow-wrap:anywhere]" title={sub}>
                {v}
              </dd>
            ) : (
              <dd className="mt-1.5 truncate font-semibold text-fg" title={`${v} ${sub}`}>
                <span className="metric text-lg">{v}</span>
                <span className="metric block truncate text-[0.6875rem] font-normal text-muted">{sub}</span>
              </dd>
            )}
          </div>
        ))}
      </dl>

      <ul className="mt-4 flex flex-wrap gap-2" aria-label="Genre tags">
        {result.genre_tags.map((t) => (
          <li key={t} className="tag">
            {t}
          </li>
        ))}
      </ul>

      {!shared && pipeline?.streamed && (
        <div className="mt-4">
          <p className="meta mb-1.5">Pipeline · time since request</p>
          <StageTrail pipeline={pipeline} active={streaming} showTimes />
        </div>
      )}

      <p className="meta mt-4 flex flex-wrap items-center gap-x-2 gap-y-1">
        {shared ? (
          <span>from a shared mix</span>
        ) : (
          <>
            <span className="metric">{result.latency_ms} ms</span>
            <span aria-hidden="true">·</span>
            <span>{result.cached ? 'cached' : 'fresh'}</span>
          </>
        )}
        {result.model && (
          <>
            <span aria-hidden="true">·</span>
            <span className="metric truncate">{result.model}</span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <span>
          <span className="metric">{result.signals.negations}</span> negation{result.signals.negations === 1 ? '' : 's'}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          intensity <span className="metric">{fmt(result.signals.intensity)}</span>
        </span>
      </p>
    </section>
  );
}
