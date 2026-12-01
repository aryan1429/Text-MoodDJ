import type { ReactNode, RefObject } from 'react';
import type { AnalyzeResponse } from '../api';
import { useElapsedSeconds } from '../hooks/useElapsed';
import type { Phase } from '../hooks/useMoodDj';
import { detectKeyword } from '../lib/keywords';
import { MOOD_KEYS, MOODS, normalizeMood, type MoodKey } from '../lib/moods';
import { safeHttpUrl } from '../lib/text';
import Equalizer from './Equalizer';
import { ProfileMeter } from './Meters';
import MoodGif from './MoodGif';
import TrackDeck from './TrackDeck';

type Props = {
  result: AnalyzeResponse | null;
  resultText: string | null;
  resultSeq: number;
  phase: Phase;
  /** When the request in flight started (drives the cold-start caption). */
  startedAt: number | null;
  /** The result on screen no longer matches the composer (edited text or a failed request). */
  stale: boolean;
  busy: boolean;
  playing: boolean;
  onPlay: () => void;
  gifOpen: boolean;
  onToggleGif: () => void;
  onRephrase: () => void;
  onSpinAgain: () => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
};

function IdleDeck({ headingRef }: { headingRef: Props['headingRef'] }) {
  const steps = [
    ['Write how you feel', 'A sentence, a diary line or some lyrics.'],
    ['We read the mood', 'Keywords map your words to one of 8 moods.'],
    ['Press play', 'A matching YouTube track lands right here.'],
  ];
  return (
    <div>
      <p className="eyebrow">Your track will appear here</p>
      <h2
        id="deck-title"
        ref={headingRef}
        tabIndex={-1}
        className="mt-3 font-display text-[1.75rem] font-semibold leading-[1.1] tracking-[-0.02em] text-fg sm:text-[2rem]"
      >
        Ready when you are
      </h2>
      <ol className="mt-6 grid gap-4 sm:grid-cols-3">
        {steps.map(([t, d], i) => (
          <li key={t} className="rounded-md border border-line bg-s1 p-4">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-soft font-display text-sm font-semibold text-accent-fg"
              aria-hidden="true"
            >
              {i + 1}
            </span>
            <p className="mt-3 font-semibold text-fg">
              <span className="sr-only">Step {i + 1}: </span>
              {t}
            </p>
            <p className="mt-1 text-sm text-muted">{d}</p>
          </li>
        ))}
      </ol>
      <div className="mt-6">
        <p id="mood-palette-title" className="meta">
          The deck takes on the colour of your mood:
        </p>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2" aria-labelledby="mood-palette-title">
          {MOOD_KEYS.map((k) => (
            <li key={k} data-mood-scope={k} className="flex items-center gap-1.5 text-sm text-muted">
              <span className="dot" aria-hidden="true" />
              {MOODS[k].label}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * Visible progress copy for the busy deck. aria-hidden: the StatusLine stays
 * the single live region, this only keeps the hero area from looking frozen.
 */
function BusyCaption({ phase, startedAt, compact }: { phase: Phase; startedAt: number | null; compact?: boolean }) {
  const waking = phase === 'waking';
  const s = useElapsedSeconds(waking ? startedAt : null);
  if (compact) {
    return (
      <p
        aria-hidden="true"
        className="mb-3 flex w-fit items-center gap-2 rounded-full border border-accent-line bg-s1 px-3 py-1.5 text-sm font-medium text-fg shadow-[0_8px_24px_-8px_rgba(0,0,0,.8)] sm:absolute sm:right-4 sm:top-4 sm:z-10 sm:mb-0"
      >
        <Equalizer className="text-accent" />
        {waking ? (
          <span>
            Waking up the DJ… <span className="tabular text-muted">{s} s</span>
          </span>
        ) : (
          'Updating…'
        )}
      </p>
    );
  }
  return (
    <div aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
      <p className="flex items-center gap-2 font-display text-lg font-semibold text-fg sm:text-xl">
        <Equalizer className="text-accent" />
        {waking ? 'Waking up the DJ…' : 'Reading your words…'}
      </p>
      {waking && (
        <p className="text-sm text-muted">
          <span className="tabular">{s} s</span> · free server, up to a minute
        </p>
      )}
    </div>
  );
}

function SkeletonDeck({ headingRef, phase, startedAt }: Pick<Props, 'headingRef' | 'phase' | 'startedAt'>) {
  return (
    <div>
      <h2 id="deck-title" ref={headingRef} tabIndex={-1} className="sr-only">
        Finding your mood
      </h2>
      <div aria-hidden="true">
        <div className="skeleton h-3 w-28" />
        <div className="skeleton mt-4 h-12 w-56 max-w-full" />
        <div className="skeleton mt-3 h-4 w-40" />
      </div>
      <div className="skeleton relative mt-6 aspect-video w-full rounded-md">
        <BusyCaption phase={phase} startedAt={startedAt} />
      </div>
    </div>
  );
}

/** Expands a keyword hit to the whole word it sits in ("close" -> "closet"). */
function wordAround(text: string, index: number, length: number): string {
  let a = index;
  let b = index + length;
  while (a > 0 && /[\p{L}\p{N}'’-]/u.test(text[a - 1])) a--;
  while (b < text.length && /[\p{L}\p{N}'’-]/u.test(text[b])) b++;
  return text.slice(a, b);
}

type Explanation = { quote: ReactNode; line: ReactNode };

/**
 * Cause and effect between the text and the mood: highlight the keyword the
 * rule-based detector reacted to. Only shown when the client mirror agrees
 * with the server's mood, so backend drift fails silently.
 */
function explain(text: string, mood: MoodKey): Explanation {
  if (mood === 'neutral') {
    return {
      quote: text,
      line: (
        <>
          <span className="font-medium text-fg">No mood keywords found.</span> Try describing how you feel.
        </>
      ),
    };
  }
  const hit = detectKeyword(text);
  if (hit.mood !== mood || !hit.keyword) {
    return { quote: text, line: <span className="tag">Keyword match</span> };
  }
  let quote: ReactNode = text;
  let inWord: string | null = null;
  if (hit.index >= 0) {
    const end = hit.index + hit.keyword.length;
    quote = (
      <>
        {text.slice(0, hit.index)}
        <mark className="rounded bg-accent-soft px-0.5 text-accent-fg">{text.slice(hit.index, end)}</mark>
        {text.slice(end)}
      </>
    );
    const word = wordAround(text, hit.index, hit.keyword.length);
    if (word.toLowerCase() !== hit.keyword) inWord = word;
  }
  return {
    quote,
    line: (
      <>
        <span className="tag mr-2">Keyword match</span>
        Heard <strong className="font-semibold text-fg">“{hit.keyword}”</strong>
        {inWord && (
          <>
            {' '}
            in <span className="text-fg wrap-anywhere">“{inWord}”</span>
          </>
        )}
      </>
    ),
  };
}

export default function Deck(props: Props) {
  const { result, resultText, resultSeq, phase, startedAt, stale, busy, playing, headingRef } = props;

  let body;
  if (!result) {
    body = busy ? (
      <SkeletonDeck headingRef={headingRef} phase={phase} startedAt={startedAt} />
    ) : (
      <IdleDeck headingRef={headingRef} />
    );
  } else {
    const mood = MOODS[normalizeMood(result.emotion)];
    const why = resultText ? explain(resultText, mood.key) : null;
    const hasGif = !!safeHttpUrl(result.meme_url);
    const dim = stale && !busy ? 'opacity-80' : '';
    let eyebrow = 'Detected mood';
    if (stale) eyebrow = playing ? 'Last result · now playing' : 'Last result';
    else if (playing) eyebrow = 'Now playing for';

    body = (
      <div
        key={resultSeq}
        className={`enter grid gap-x-8 gap-y-6 transition-opacity duration-base xl:grid-cols-[minmax(0,1fr)_minmax(0,17rem)] ${busy ? 'pointer-events-none opacity-[.55]' : ''}`}
      >
        {/* Readout */}
        <div className={`min-w-0 transition-opacity duration-base xl:col-start-1 xl:row-start-1 ${dim}`}>
          <p className="eyebrow">{eyebrow}</p>
          <h2
            id="deck-title"
            ref={headingRef}
            tabIndex={-1}
            className="mt-2 flex items-center gap-3 font-display text-[clamp(2.25rem,1.6rem+2.6vw,3.5rem)] font-semibold leading-none tracking-[-0.02em] text-accent-fg"
          >
            {mood.label}
            <span className="text-[0.6em]" aria-hidden="true">
              {mood.emoji}
            </span>
          </h2>
          <p className="mt-2 text-muted">{mood.tagline}.</p>

          {resultText && why && (
            <figure className="mt-4">
              <figcaption className="text-sm text-subtle">From your words:</figcaption>
              <blockquote className="mt-1 line-clamp-2 text-muted wrap-anywhere" title={resultText}>
                <q>{why.quote}</q>
              </blockquote>
            </figure>
          )}

          {why && <p className="mt-3 text-sm text-muted">{why.line}</p>}

          <button type="button" className="btn btn-text -ml-2 mt-1 text-sm" onClick={props.onRephrase}>
            Not quite right? Rephrase or try an example
          </button>
        </div>

        {/* Track: right after the readout on narrow screens, full width under it on xl */}
        <div className="min-w-0 border-t border-line pt-5 xl:col-span-2 xl:row-start-2">
          <TrackDeck
            track={result.track}
            playing={playing}
            onPlay={props.onPlay}
            onSpinAgain={props.onSpinAgain}
            busy={busy}
          />
        </div>

        {/* Mood profile: secondary, so it follows the track below xl */}
        <div
          className={`min-w-0 self-start rounded-md border border-line bg-s1 p-4 transition-opacity duration-base xl:col-start-2 xl:row-start-1 ${dim}`}
        >
          <h3 className="eyebrow leading-snug">Typical sound</h3>
          <p className="meta mt-1">Profile per mood, not measured from your text</p>
          <div className="mt-4 grid gap-3">
            <ProfileMeter axis="energy" value={mood.energy} />
            <ProfileMeter axis="tempo" value={mood.tempo} />
            <ProfileMeter axis="brightness" value={mood.brightness} />
          </div>
          <ul className="mt-4 flex flex-wrap gap-2" aria-label="Vibe tags">
            {mood.tags.map((t) => (
              <li key={t} className="tag">
                {t}
              </li>
            ))}
          </ul>
        </div>

        {hasGif && (
          <div className="-mt-3 min-w-0 xl:col-span-2 xl:row-start-3">
            <MoodGif url={result.meme_url} moodLabel={mood.label} open={props.gifOpen} onToggle={props.onToggleGif} />
          </div>
        )}
      </div>
    );
  }

  return (
    <section
      aria-labelledby="deck-title"
      aria-busy={busy || undefined}
      className="deck relative scroll-mt-3 p-4 sm:p-6"
      data-playing={playing}
    >
      {result && busy && <BusyCaption phase={phase} startedAt={startedAt} compact />}
      {body}
    </section>
  );
}
