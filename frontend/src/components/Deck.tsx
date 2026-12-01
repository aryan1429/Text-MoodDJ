import type { RefObject } from 'react';
import type { MixState } from '../../shared/mix';
import { findKeywordRanges, segmentText } from '../../shared/highlight';
import type { AnalyzeMoodResponse } from '../api';
import type { SynthState } from '../audio/useSynth';
import { useElapsedSeconds } from '../hooks/useElapsed';
import type { Phase, Pipeline, TrackState } from '../hooks/useMoodDj';
import { MOOD_KEYS, MOODS } from '../lib/moods';
import { safeHttpUrl } from '../lib/text';
import Equalizer from './Equalizer';
import MoodGif from './MoodGif';
import ShareBar from './ShareBar';
import StageTrail from './StageTrail';
import SynthDeck from './SynthDeck';
import Telemetry from './Telemetry';
import TrackDeck from './TrackDeck';

type Props = {
  result: AnalyzeMoodResponse | null;
  resultText: string | null;
  resultSeq: number;
  phase: Phase;
  /** When the request in flight started (drives the slow-request caption). */
  startedAt: number | null;
  /** The result on screen no longer matches the composer (edited text or a failed request). */
  stale: boolean;
  busy: boolean;
  track: TrackState;
  /** The YouTube player is playing. */
  playing: boolean;
  onPlay: () => void;
  synth: SynthState;
  /** The live mix is about to start (the YouTube player should stop). */
  onSynthStart: () => void;
  reducedMotion: boolean;
  gifOpen: boolean;
  onToggleGif: () => void;
  onRephrase: () => void;
  onSpinAgain: () => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** Server-sent stages of the current / last analysis. */
  pipeline: Pipeline | null;
  /** Stages are still arriving (after the result showed, the track is being looked up). */
  streaming: boolean;
  origin: 'live' | 'shared';
  /** Id of the shared mix on screen. */
  sharedId: string | null;
  onShared: (id: string, mix: MixState) => void;
};

function IdleDeck({ headingRef }: { headingRef: Props['headingRef'] }) {
  const steps = [
    ['Write how you feel', 'A sentence, a diary line or some lyrics.'],
    ['We read the mood', 'Valence, energy, tempo and key, from your words.'],
    ['Press play', 'A live mix made in your browser, plus a matching track.'],
  ];
  return (
    <div>
      <p className="eyebrow">Your mix will appear here</p>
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
function BusyCaption({ phase, startedAt, compact, pipeline }: { phase: Phase; startedAt: number | null; compact?: boolean; pipeline: Pipeline | null }) {
  const slow = phase === 'waking';
  const s = useElapsedSeconds(slow ? startedAt : null);
  if (compact) {
    return (
      <p
        aria-hidden="true"
        className="mb-3 flex w-fit items-center gap-2 rounded-full border border-accent-line bg-s1 px-3 py-1.5 text-sm font-medium text-fg shadow-[0_8px_24px_-8px_rgba(0,0,0,.8)] sm:absolute sm:right-4 sm:top-4 sm:z-10 sm:mb-0"
      >
        <Equalizer className="text-accent" />
        {slow ? (
          <span>
            Still analyzing… <span className="metric text-muted">{s} s</span>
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
        {slow ? 'Still analyzing…' : 'Reading your words…'}
      </p>
      {slow && (
        <p className="text-sm text-muted">
          <span className="metric">{s} s</span> · taking longer than usual
        </p>
      )}
      <div className="mt-1 flex justify-center">
        <StageTrail pipeline={pipeline} active />
      </div>
    </div>
  );
}

function SkeletonDeck({ headingRef, phase, startedAt, pipeline }: Pick<Props, 'headingRef' | 'phase' | 'startedAt' | 'pipeline'>) {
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
        <BusyCaption phase={phase} startedAt={startedAt} pipeline={pipeline} />
      </div>
    </div>
  );
}

/** The analysed text with the engine's keywords highlighted (cause and effect). */
function HighlightedQuote({ text, keywords }: { text: string; keywords: readonly string[] }) {
  const segments = segmentText(text, findKeywordRanges(text, keywords));
  return (
    <q>
      {segments.map((s, i) =>
        s.hit ? (
          <mark key={i} className="rounded bg-accent-soft px-0.5 text-accent-fg">
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </q>
  );
}

export default function Deck(props: Props) {
  const { result, resultText, resultSeq, phase, startedAt, stale, busy, playing, headingRef, synth } = props;

  let body;
  if (!result) {
    body = busy ? (
      <SkeletonDeck headingRef={headingRef} phase={phase} startedAt={startedAt} pipeline={props.pipeline} />
    ) : (
      <IdleDeck headingRef={headingRef} />
    );
  } else {
    const mood = MOODS[result.mood];
    const keywords = result.signals.keywords;
    const hasGif = !!safeHttpUrl(props.track.memeUrl);
    const dim = stale && !busy ? 'opacity-80' : '';
    let eyebrow = 'Detected mood';
    if (stale) eyebrow = 'Last result';
    else if (playing || synth.playing) eyebrow = 'Now playing for';

    body = (
      <div
        key={resultSeq}
        className={`enter grid gap-x-8 gap-y-6 transition-opacity duration-base xl:grid-cols-[minmax(0,1fr)_minmax(0,19rem)] ${busy ? 'pointer-events-none opacity-[.55]' : ''}`}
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

          {resultText && (
            <figure className="mt-4">
              <figcaption className="text-sm text-subtle">
                {props.origin === 'shared' ? 'From the shared text' : 'From your words'}{keywords.length ? ' (the words that set the mood are highlighted)' : ''}:
              </figcaption>
              <blockquote className="mt-1 line-clamp-3 text-muted wrap-anywhere" title={resultText}>
                <HighlightedQuote text={resultText} keywords={keywords} />
              </blockquote>
            </figure>
          )}

          <p className="mt-3 text-sm text-muted">
            <span className="font-medium text-fg">Why: </span>
            {result.reasoning_summary}
            {result.mood === 'neutral' && keywords.length === 0 && ' Try describing how you feel.'}
          </p>

          <button type="button" className="btn btn-text -ml-2 mt-1 justify-start text-left text-sm" onClick={props.onRephrase}>
            {props.origin === 'shared' ? 'Make it yours: remix the words or try an example' : 'Not quite right? Rephrase or try an example'}
          </button>

          <div className="mt-3">
            <ShareBar
              result={result}
              resultText={resultText}
              track={props.track.phase === 'ready' ? props.track.track : null}
              controls={synth.controls}
              sharedId={props.sharedId}
              busy={busy}
              onShared={props.onShared}
            />
          </div>
        </div>

        {/* Live mix: the payoff, right after the readout on every layout */}
        <div className="min-w-0 border-t border-line pt-5 xl:col-span-2 xl:row-start-2">
          <SynthDeck
            synth={synth}
            keyScale={result.key_scale}
            preset={result.synth_preset}
            energy={result.energy}
            reducedMotion={props.reducedMotion}
            onBeforeStart={props.onSynthStart}
          />
        </div>

        {/* Matching YouTube track */}
        <div className="min-w-0 border-t border-line pt-5 xl:col-span-2 xl:row-start-3">
          <TrackDeck
            state={props.track}
            playing={playing}
            onPlay={props.onPlay}
            onSpinAgain={props.onSpinAgain}
            busy={busy}
          />
        </div>

        {/* Telemetry: beside the readout on xl, after the players below xl */}
        <div className={`min-w-0 self-start transition-opacity duration-base xl:col-start-2 xl:row-start-1 ${dim}`}>
          <Telemetry result={result} shared={props.origin === 'shared'} pipeline={props.pipeline} streaming={props.streaming} />
        </div>

        {hasGif && (
          <div className="-mt-3 min-w-0 xl:col-span-2 xl:row-start-4">
            <MoodGif url={props.track.memeUrl} moodLabel={mood.label} open={props.gifOpen} onToggle={props.onToggleGif} />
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
      data-playing={playing || synth.playing}
    >
      {result && busy && <BusyCaption phase={phase} startedAt={startedAt} pipeline={props.pipeline} compact />}
      {body}
    </section>
  );
}
