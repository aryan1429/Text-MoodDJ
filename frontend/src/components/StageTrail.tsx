import type { Pipeline } from '../hooks/useMoodDj';

type Step = { key: string; label: string; ms: number | undefined };

function steps(p: Pipeline): Step[] {
  const s = p.stages;
  const lookup: Step =
    s['cache-hit'] !== undefined
      ? { key: 'cache-hit', label: 'Cache hit', ms: s['cache-hit'] }
      : {
          key: 'analyzing',
          label: p.engine === 'groq-llm' ? 'LLM reading' : p.engine === 'heuristic' ? 'Lexicon reading' : 'Reading',
          ms: s.analyzing,
        };
  return [
    { key: 'received', label: 'Received', ms: s.received },
    lookup,
    { key: 'validated', label: 'Validated', ms: s.validated },
    { key: 'track', label: 'Track', ms: s.track },
    { key: 'done', label: 'Done', ms: s.done },
  ];
}

const fmt = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);

/**
 * Staged telemetry: the server-sent stages of the current analysis, each lit
 * as it arrives (the first unlit one pulses while busy). Decorative for screen
 * readers: the status line remains the single live region.
 */
export default function StageTrail({ pipeline, active, showTimes = false }: { pipeline: Pipeline | null; active: boolean; showTimes?: boolean }) {
  if (!pipeline || !pipeline.streamed) return null;
  const list = steps(pipeline);
  const firstPending = list.findIndex((st) => st.ms === undefined);
  return (
    <ol className="stages" aria-hidden="true">
      {list.map((st, i) => {
        const state = st.ms !== undefined ? 'done' : active && i === firstPending ? 'active' : 'pending';
        return (
          <li key={st.key} className="stage" data-state={state}>
            {st.label}
            {showTimes && st.ms !== undefined && <span className="metric text-subtle">{fmt(st.ms)}</span>}
          </li>
        );
      })}
    </ol>
  );
}
