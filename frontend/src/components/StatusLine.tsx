import type { ReactNode } from 'react';
import type { AnalyzeMoodResponse } from '../api';
import { useElapsedSeconds } from '../hooks/useElapsed';
import type { Phase, TrackState } from '../hooks/useMoodDj';
import { successMessage, successShort } from '../lib/messages';
import Equalizer from './Equalizer';

type Props = {
  phase: Phase;
  startedAt: number | null;
  result: AnalyzeMoodResponse | null;
  track: TrackState;
  /** Scrolls to the deck heading (offered below lg, where the deck sits under the composer). */
  onSeeResult: () => void;
};

function Elapsed({ since }: { since: number }) {
  const s = useElapsedSeconds(since);
  return (
    <span className="meta shrink-0 pt-px" aria-hidden="true">
      · {s} s
    </span>
  );
}

/**
 * The single polite live region. Only phase changes alter its text, so the
 * elapsed counter (outside the region) is never announced. On success the full
 * sentence is for screen readers only; sighted users get a one-line
 * confirmation, since the deck already shows the details.
 */
export default function StatusLine({ phase, startedAt, result, track, onSeeResult }: Props) {
  let content: ReactNode = null;
  if (phase === 'analyzing') {
    content = (
      <>
        <Equalizer className="mr-2 text-accent" />
        Reading your words…
      </>
    );
  } else if (phase === 'waking') {
    content = (
      <>
        <Equalizer className="mr-2 text-accent" />
        <strong className="font-semibold text-fg">Still working.</strong>{' '}
        The mood engine is taking longer than usual.
      </>
    );
  } else if (phase === 'success' && result) {
    content = (
      <>
        <span className="sr-only">{successMessage(result, track)}</span>
        <span aria-hidden="true">
          <span className="mr-1.5 font-semibold text-accent-fg">✓</span>
          {successShort(result, track)}
        </span>
      </>
    );
  }

  return (
    <div className="flex flex-wrap items-start gap-x-2 text-sm text-muted">
      <p role="status" aria-live="polite" aria-atomic="true" className="min-w-0 wrap-anywhere">
        {content}
        {phase === 'idle' && (
          <span className="meta coarse:hidden" aria-hidden="true">
            Tip: press <kbd className="kbd">/</kbd> to jump to the text box
          </span>
        )}
      </p>
      {phase === 'waking' && startedAt != null && <Elapsed since={startedAt} />}
      {phase === 'success' && result && (
        <a
          href="#deck-title"
          className="-my-3 inline-flex min-h-[44px] items-center px-1 font-medium text-accent-fg underline decoration-accent-line underline-offset-4 lg:hidden"
          onClick={(e) => {
            e.preventDefault();
            onSeeResult();
          }}
        >
          See result <span aria-hidden="true">↓</span>
        </a>
      )}
    </div>
  );
}
