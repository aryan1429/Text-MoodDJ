import { useEffect, useState } from 'react';
import type { HistoryState } from '../hooks/useMoodDj';
import { MOODS, normalizeMood } from '../lib/moods';
import { formatAbsolute, formatRelative, parseServerTime } from '../lib/time';
import { RetryIcon } from './Icons';

type Props = {
  history: HistoryState;
  currentText: string | null;
  busy: boolean;
  onRerun: (text: string) => void;
  onRetry?: () => void;
};

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}

export default function HistoryPanel({ history, currentText, busy, onRerun, onRetry }: Props) {
  const now = useNow(60_000);
  const { status, items } = history;
  // Only the newest row with the on-screen text is "current" (re-runs repeat a text).
  const currentIndex = currentText == null ? -1 : items.findIndex((it) => it.text.trim() === currentText);

  return (
    <section aria-labelledby="hist-title" className="panel p-4 sm:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="hist-title" className="font-display text-[1.25rem] font-semibold leading-[1.3] tracking-[-0.01em] text-fg">
          Recent moods
        </h2>
        {status === 'ready' && items.length > 0 && (
          <span className="meta">
            {items.length} {items.length === 1 ? 'entry' : 'entries'}
          </span>
        )}
      </div>

      {status === 'loading' && (
        <ul className="mt-4 grid gap-2" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className="rounded-md bg-s2 p-3">
              <div className="skeleton h-3 w-24" />
              <div className="skeleton mt-2 h-3 w-4/5" />
            </li>
          ))}
        </ul>
      )}
      {status === 'loading' && <p className="sr-only">Loading history…</p>}

      {status === 'error' && onRetry && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-sm text-muted">Couldn't load history.</p>
          <button type="button" className="btn btn-text text-sm" onClick={onRetry}>
            <RetryIcon size={14} />
            Retry
          </button>
        </div>
      )}

      {status === 'ready' && items.length === 0 && (
        <p className="mt-3 text-sm text-muted">Your last 10 moods will show up here, saved on this device only. Try an example above.</p>
      )}

      {status === 'ready' && items.length > 0 && (
        <ol className="-mx-2 mt-3 grid gap-1 lg:max-h-[max(12rem,min(28rem,calc(100dvh-28rem)))] lg:overflow-y-auto lg:px-0">
          {items.map((item, i) => {
            const mood = MOODS[normalizeMood(item.emotion)];
            const date = parseServerTime(item.created_at);
            const rel = formatRelative(date, now);
            const abs = formatAbsolute(date);
            const current = i === currentIndex;
            return (
              <li key={item.id ?? `${item.created_at}-${i}`} className="px-2">
                <button
                  type="button"
                  data-mood-scope={mood.key}
                  aria-current={current || undefined}
                  aria-disabled={busy || undefined}
                  aria-label={`Re-run: ${item.text}. Was ${mood.label}${rel ? `, ${rel}` : ''}`}
                  onClick={() => {
                    if (!busy) onRerun(item.text);
                  }}
                  className="relative grid min-h-[56px] w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-md px-3 py-2.5 text-left transition-colors duration-fast ease-standard hover:bg-s3 active:translate-y-px aria-[current=true]:bg-s2 aria-[disabled=true]:cursor-not-allowed"
                >
                  {current && (
                    <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-[var(--m)]" aria-hidden="true" />
                  )}
                  <span className="dot" aria-hidden="true" />
                  <span className="text-sm font-semibold text-[var(--m-text)]">{mood.label}</span>
                  <time className="meta" dateTime={Number.isNaN(date.getTime()) ? item.created_at : date.toISOString()} title={abs}>
                    {rel}
                  </time>
                  <span className="col-span-2 col-start-2 line-clamp-2 text-sm text-muted wrap-anywhere">
                    {item.text}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
