import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppHeader from './components/AppHeader';
import Composer from './components/Composer';
import Deck from './components/Deck';
import ErrorPanel from './components/ErrorPanel';
import HistoryPanel from './components/HistoryPanel';
import PresetChips from './components/PresetChips';
import StatusLine from './components/StatusLine';
import { useHotkeys } from './hooks/useHotkeys';
import { usePrefersReducedMotion } from './hooks/useMediaQuery';
import { useMoodDj } from './hooks/useMoodDj';
import { useSynth } from './audio/useSynth';
import type { PageMood } from './lib/moods';
import { isMac } from './lib/platform';

const REPO_URL = 'https://github.com/aryan1429/Text-MoodDJ';

function focusAtEnd(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.focus();
  const end = el.value.length;
  el.setSelectionRange(end, end);
}

export default function App() {
  const { state, busy, analyze, retry, dismissError, spinTrack } = useMoodDj();
  const { phase, result, resultText, resultSeq, error } = state;
  const synth = useSynth(result, resultSeq);

  const [text, setText] = useState('');
  /** The user's own text, saved when a preset / history row / re-roll replaced it. */
  const [savedDraft, setSavedDraft] = useState<string | null>(null);
  /** Last text put into the composer by a preset / history row (not typed by the user). */
  const injectedRef = useRef<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [howOpen, setHowOpen] = useState(false);
  // Player / GIF state belongs to one result: it resets when resultSeq changes.
  const [playingSeq, setPlayingSeq] = useState<number | null>(null);
  const [gifSeq, setGifSeq] = useState<number | null>(null);
  const playing = playingSeq === resultSeq && !!result;
  const gifOpen = gifSeq === resultSeq && !!result;

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const deckHeadingRef = useRef<HTMLHeadingElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const modKey = useMemo(() => (isMac() ? '⌘' : 'Ctrl'), []);

  const mood: PageMood = result ? result.mood : 'idle';
  const trimmedText = text.trim();
  // The deck's result no longer describes what is in the composer.
  const stale = !!result && (phase === 'error' || (trimmedText !== '' && trimmedText !== resultText));

  // Mood accent lives on <html> so the glow, deck and CTA all cross-fade together.
  // It only changes on success; analyzing and errors keep the previous mood.
  // Before the first result the brand accent ("idle") is used.
  useEffect(() => {
    document.documentElement.dataset.mood = mood;
  }, [mood]);

  const run = useCallback(
    (raw: string) => {
      const t = raw.trim();
      if (!t || busy) return;
      setInvalid(false);
      void analyze(t);
    },
    [analyze, busy],
  );

  const runFromElsewhere = useCallback(
    (t: string) => {
      if (busy) return;
      // Presets and history rows replace the composer text. Keep the
      // user's own unsent words so one stray tap can't lose a pasted lyric. While a
      // draft is already saved, the composer holds injected text, so don't overwrite it.
      const current = text.trim();
      const ownText = current !== '' && current !== resultText && current !== injectedRef.current;
      if (savedDraft == null && ownText && current !== t.trim()) {
        setSavedDraft(text);
      }
      injectedRef.current = t.trim();
      setText(t);
      run(t);
    },
    [busy, run, text, resultText, savedDraft],
  );

  const restoreDraft = useCallback(() => {
    if (savedDraft == null) return;
    setText(savedDraft);
    setSavedDraft(null);
    setInvalid(false);
    // Wait for the textarea to receive the restored value before placing the caret.
    window.requestAnimationFrame(() => focusAtEnd(textareaRef.current));
  }, [savedDraft]);

  // After a new result: on narrow layouts bring the Deck into view and move focus
  // to its heading; on desktop focus stays in the composer (the live region announces).
  const lastHandledSeq = useRef(0);
  useEffect(() => {
    if (resultSeq === 0 || resultSeq === lastHandledSeq.current) return;
    lastHandledSeq.current = resultSeq;
    if (window.matchMedia('(min-width: 1024px)').matches) return;
    const h = deckHeadingRef.current;
    if (!h) return;
    const deck = h.closest('section') ?? h;
    const top = deck.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.6) {
      deck.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
    }
    h.focus({ preventScroll: true });
  }, [resultSeq, reducedMotion]);

  /** "See result" link under the CTA (narrow layouts): jump to the deck heading. */
  const seeResult = useCallback(() => {
    const h = deckHeadingRef.current;
    if (!h) return;
    (h.closest('section') ?? h).scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
    h.focus({ preventScroll: true });
  }, [reducedMotion]);

  // Error focus rules (DESIGN_SYSTEM §6.6).
  useEffect(() => {
    if (!error) return;
    if (error.kind === 'empty') {
      setInvalid(true);
      textareaRef.current?.focus();
      return;
    }
    const active = document.activeElement;
    if (active instanceof HTMLButtonElement && active.type === 'submit') {
      retryRef.current?.focus();
    }
  }, [error]);

  useHotkeys({
    onSlash: () => {
      textareaRef.current?.scrollIntoView({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' });
      focusAtEnd(textareaRef.current);
    },
    onEscape: () => {
      if (error) {
        dismissError();
        return true;
      }
      if (gifOpen) {
        setGifSeq(null);
        return true;
      }
      if (howOpen) {
        setHowOpen(false);
        return true;
      }
      return false;
    },
  });

  return (
    <>
      <div className="ambient" aria-hidden="true" />
      <a
        href="#mood-text"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-s3 focus:px-4 focus:py-3 focus:text-fg"
      >
        Skip to the text box
      </a>

      <AppHeader
        server={state.server}
        engines={state.engines}
        howOpen={howOpen}
        onToggleHow={() => setHowOpen((o) => !o)}
        modKey={modKey}
      />

      <main
        id="main"
        className="mx-auto grid max-w-[720px] gap-4 px-4 pb-8 pt-2 sm:gap-6 sm:px-6 sm:pt-4 lg:max-w-page lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-8 lg:px-8"
      >
        <h1 className="sr-only">Text Mood DJ: turn how you feel into a track</h1>

        <div className="min-w-0 sm:panel sm:p-6 lg:col-span-5 lg:row-start-1">
          <Composer
            value={text}
            onChange={(v) => {
              setText(v);
              setSavedDraft(null);
              if (invalid && v.trim()) setInvalid(false);
            }}
            onSubmit={(t) => {
              setSavedDraft(null);
              run(t);
            }}
            phase={phase}
            invalid={invalid}
            onInvalid={() => setInvalid(true)}
            resultText={resultText}
            modKey={modKey}
            textareaRef={textareaRef}
          />

          <div className="mt-4 grid gap-3">
            <StatusLine phase={phase} startedAt={state.startedAt} result={result} track={state.track} onSeeResult={seeResult} />
            {savedDraft != null && (
              <p className="flex flex-wrap items-center gap-x-1 text-sm text-muted">
                <span>Your own text was replaced.</span>
                <button type="button" className="btn btn-text -ml-2 text-sm sm:ml-0" onClick={restoreDraft}>
                  Restore your text
                </button>
              </p>
            )}
            {error && (
              <ErrorPanel
                error={error}
                hasResult={!!result}
                canRetry={!!state.lastText}
                onRetry={retry}
                onDismiss={() => {
                  dismissError();
                  focusAtEnd(textareaRef.current);
                }}
                retryRef={retryRef}
              />
            )}
          </div>

          <hr className="my-5 border-line" />

          <PresetChips busy={busy} onPick={(p) => runFromElsewhere(p.text)} />
        </div>

        <div className="min-w-0 lg:col-span-7 lg:col-start-6 lg:row-span-2 lg:row-start-1">
          <Deck
            result={result}
            resultText={resultText}
            resultSeq={resultSeq}
            phase={phase}
            startedAt={state.startedAt}
            stale={stale}
            busy={busy}
            track={state.track}
            playing={playing}
            onPlay={() => {
              synth.stop();
              setPlayingSeq(resultSeq);
            }}
            synth={synth}
            onSynthStart={() => setPlayingSeq(null)}
            reducedMotion={reducedMotion}
            gifOpen={gifOpen}
            onToggleGif={() => setGifSeq((s) => (s === resultSeq ? null : resultSeq))}
            onRephrase={() => {
              textareaRef.current?.scrollIntoView({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' });
              focusAtEnd(textareaRef.current);
            }}
            onSpinAgain={() => {
              setPlayingSeq(null);
              spinTrack();
            }}
            headingRef={deckHeadingRef}
          />
        </div>

        <div className="min-w-0 lg:col-span-5 lg:row-start-2">
          <HistoryPanel
            history={state.history}
            currentText={resultText}
            busy={busy}
            onRerun={runFromElsewhere}
          />
        </div>
      </main>

      <footer className="mx-auto max-w-page px-4 pb-8 sm:px-6 lg:px-8">
        <p className="meta flex flex-wrap items-center gap-x-2">
          <span>History stays on this device. The live mix is generated in your browser. Tracks via YouTube, GIFs via GIPHY.</span>
          <span>
            Built by Aryan Aligeti ·{' '}
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center text-muted underline decoration-line underline-offset-4 hover:text-fg"
            >
              Source on GitHub<span className="sr-only"> (opens in new tab)</span>
            </a>
          </span>
        </p>
      </footer>
    </>
  );
}
