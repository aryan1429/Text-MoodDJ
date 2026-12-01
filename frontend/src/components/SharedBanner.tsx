import type { RefObject } from 'react';
import type { SharedState } from '../hooks/useMoodDj';
import { formatAbsolute, formatRelative, parseServerTime } from '../lib/time';
import Equalizer from './Equalizer';
import { AlertIcon, CloseIcon, RemixIcon } from './Icons';

type Props = {
  shared: SharedState;
  /** Mood label of the mix on screen (for the sentence). */
  moodLabel: string | null;
  onRemix: () => void;
  onStartFresh: () => void;
  /** Scrolls to the deck (offered below lg, where the deck sits under the composer). */
  onListen: () => void;
  headingRef: RefObject<HTMLParagraphElement | null>;
};

/**
 * Top-of-page banner for /mix/:id links: says this is someone's shared mix,
 * offers Remix (their words into the composer) and Start fresh. Loading and
 * broken-link states live here too, so the rest of the page works as usual.
 */
export default function SharedBanner({ shared, moodLabel, onRemix, onStartFresh, onListen, headingRef }: Props) {
  if (shared.status === 'loading') {
    return (
      <div className="banner" aria-busy="true">
        <p className="flex items-center gap-2 text-sm text-fg">
          <Equalizer className="text-accent" />
          Loading the shared mix…
        </p>
      </div>
    );
  }

  if (shared.status === 'error') {
    return (
      <div className="banner" role="alert" style={{ borderColor: 'color-mix(in srgb, var(--danger) 40%, transparent)' }}>
        <AlertIcon size={20} className="shrink-0 text-danger" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-fg">This mix couldn't be opened</p>
          <p className="text-sm text-muted">{shared.message}</p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={onStartFresh}>
          Make your own mix
        </button>
      </div>
    );
  }

  const date = parseServerTime(shared.createdAt);
  const rel = formatRelative(date, Date.now());
  return (
    <section className="banner" aria-labelledby="shared-banner-title">
      <div className="min-w-0 flex-[1_1_16rem]">
        <p className="eyebrow text-accent-fg" aria-hidden="true">
          Shared mix
        </p>
        <p id="shared-banner-title" ref={headingRef} tabIndex={-1} className="mt-1.5 font-semibold text-fg">
          <span className="sr-only">Shared mix: </span>
          {moodLabel ? `Someone shared a ${moodLabel.toLowerCase()} mix with you.` : 'Someone shared a mix with you.'}
        </p>
        <p className="meta mt-1 flex flex-wrap gap-x-2">
          {rel && (
            <time dateTime={shared.createdAt} title={formatAbsolute(date)}>
              Made {rel}
            </time>
          )}
          {shared.views != null && (
            <span>
              · <span className="metric">{shared.views}</span> {shared.views === 1 ? 'play' : 'plays'}
            </span>
          )}
          {!shared.hasText && <span>· The sharer kept their words private</span>}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-ghost lg:hidden" onClick={onListen}>
          Hear it <span aria-hidden="true">↓</span>
        </button>
        <button type="button" className="btn btn-primary" onClick={onRemix}>
          <RemixIcon size={18} />
          Remix
        </button>
        <button type="button" className="btn btn-text text-muted" onClick={onStartFresh} aria-label="Close the shared mix and start fresh">
          <CloseIcon size={16} />
          <span className="hidden sm:inline">Start fresh</span>
        </button>
      </div>
    </section>
  );
}
