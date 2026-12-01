import type { RefObject } from 'react';
import type { UiError } from '../lib/errors';
import { AlertIcon, RetryIcon } from './Icons';

type Props = {
  error: UiError;
  /** A previous result is still on screen (the deck labels it "Last result"). */
  hasResult: boolean;
  canRetry: boolean;
  onRetry: () => void;
  onDismiss: () => void;
  retryRef: RefObject<HTMLButtonElement | null>;
};

export default function ErrorPanel({ error, hasResult, canRetry, onRetry, onDismiss, retryRef }: Props) {
  return (
    <div
      role="alert"
      className="rounded-md border p-4"
      style={{
        background: 'var(--danger-soft)',
        borderColor: 'color-mix(in srgb, var(--danger) 40%, transparent)',
      }}
    >
      <div className="flex items-start gap-3">
        <AlertIcon size={20} className="mt-0.5 shrink-0 text-danger" />
        <div className="min-w-0">
          <p className="font-semibold text-fg">{error.title}</p>
          <p className="mt-1 text-sm text-muted">
            {error.body}
            {hasResult && error.kind !== 'empty' && ' Your last result is still shown.'}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2 pl-0 sm:pl-8">
        {canRetry && error.kind !== 'empty' && (
          <button ref={retryRef} type="button" className="btn btn-ghost border-danger" onClick={onRetry}>
            <RetryIcon size={16} />
            Retry
          </button>
        )}
        <button type="button" className="btn btn-text text-muted" onClick={onDismiss}>
          Dismiss
          <span className="sr-only"> error</span>
        </button>
      </div>
    </div>
  );
}
