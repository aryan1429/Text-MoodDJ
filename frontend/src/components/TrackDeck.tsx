import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Track } from '../api';
import { decodeEntities, isSearchUrl, safeHttpUrl, youtubeId } from '../lib/text';
import { ExternalIcon, PlayIcon, SearchIcon, ShuffleIcon, WaveMark } from './Icons';

type Props = {
  track: Track | null;
  playing: boolean;
  onPlay: () => void;
  onSpinAgain: () => void;
  busy: boolean;
};

function Placeholder() {
  return (
    <div className="flex h-full w-full items-center justify-center bg-accent-soft text-accent" aria-hidden="true">
      <WaveMark size={64} strokeWidth={1.5} />
    </div>
  );
}

function ExternalLink({ href, children, primary }: { href: string; children: ReactNode; primary?: boolean }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`btn ${primary ? 'btn-primary' : 'btn-ghost'} w-full sm:w-auto`}
    >
      {children}
      <ExternalIcon size={16} />
      <span className="sr-only"> (opens in new tab)</span>
    </a>
  );
}

export default function TrackDeck({ track, playing, onPlay, onSpinAgain, busy }: Props) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (playing) iframeRef.current?.focus();
  }, [playing]);

  const spin = (
    <div className="flex flex-wrap items-center gap-x-2">
      <button
        type="button"
        className="btn btn-text"
        onClick={onSpinAgain}
        aria-disabled={busy || undefined}
        aria-describedby="spin-hint"
      >
        <ShuffleIcon size={16} />
        Spin another
      </button>
      <span id="spin-hint" className="meta">
        Same text, new pick · adds to history
      </span>
    </div>
  );

  if (!track) {
    return (
      <div>
        <h3 className="eyebrow">Your track</h3>
        <p className="mt-3 text-muted">No track this time. The DJ couldn't find one for this mood.</p>
        <div className="mt-2">{spin}</div>
      </div>
    );
  }

  const title = decodeEntities(track.track_name) || 'Untitled track';
  const artist = decodeEntities(track.artist);
  const id = youtubeId(track.video_id, track.embed_url);
  const ytUrl = safeHttpUrl(track.youtube_url);
  const ytmUrl = safeHttpUrl(track.youtube_music_url);
  const search = isSearchUrl(track.youtube_url);
  const thumb = id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : safeHttpUrl(track.thumbnail);
  const showThumb = !!thumb && !thumbFailed;
  // Starts with the visible text "Play here" (WCAG 2.5.3 label in name).
  const playLabel = `Play here: ${title}${artist ? ` by ${artist}` : ''}`;
  const embedSrc = id
    ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1&playsinline=1`
    : null;

  return (
    <div>
      <h3 className="eyebrow">{playing ? 'Now playing' : 'Your track'}</h3>

      <div className="relative mt-3 aspect-video w-full overflow-hidden rounded-md bg-s3">
        {playing && embedSrc ? (
          <iframe
            ref={iframeRef}
            className="absolute inset-0 h-full w-full"
            src={embedSrc}
            title={`YouTube player: ${title}`}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <>
            {showThumb ? (
              <img
                src={thumb}
                alt=""
                width={480}
                height={270}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
                onError={() => setThumbFailed(true)}
              />
            ) : (
              <Placeholder />
            )}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/60 to-transparent"
              aria-hidden="true"
            />
            {embedSrc && (
              <button
                type="button"
                onClick={onPlay}
                // Pointer shortcut on the poster. Keyboard and screen-reader users get the
                // explicit "Play here" button below, so this one stays out of the tab order.
                tabIndex={-1}
                aria-hidden="true"
                className="group absolute inset-0 flex items-center justify-center rounded-md"
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-accent text-on-accent shadow-[0_8px_24px_-6px_rgba(0,0,0,.7)] ring-4 ring-black/40 transition-transform duration-fast ease-standard group-hover:scale-[1.04] motion-reduce:transform-none sm:h-16 sm:w-16">
                  <PlayIcon size={26} className="ml-1" />
                </span>
              </button>
            )}
          </>
        )}
      </div>

      <div className="mt-3 min-w-0">
        <p className="line-clamp-2 text-[1.0625rem] font-semibold leading-[1.35] text-fg wrap-anywhere" title={title}>
          {title}
        </p>
        {artist && <p className="mt-0.5 truncate text-sm text-muted">{artist}</p>}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 min-[400px]:grid-cols-2 sm:flex sm:flex-wrap">
        {embedSrc && !playing && (
          <button
            type="button"
            className="btn btn-primary w-full min-[400px]:col-span-2 sm:w-auto"
            onClick={onPlay}
            aria-label={playLabel}
          >
            <PlayIcon size={18} />
            Play here
          </button>
        )}
        {ytUrl && (
          <ExternalLink href={ytUrl} primary={!embedSrc}>
            {search ? (
              <>
                <SearchIcon size={16} />
                Search on YouTube
              </>
            ) : (
              'YouTube'
            )}
          </ExternalLink>
        )}
        {ytmUrl && <ExternalLink href={ytmUrl}>{isSearchUrl(track.youtube_music_url) ? 'Search YouTube Music' : 'YouTube Music'}</ExternalLink>}
      </div>

      <div className="mt-2">{spin}</div>
    </div>
  );
}
