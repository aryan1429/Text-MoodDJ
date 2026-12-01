import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppHeader from './components/AppHeader';
import Composer from './components/Composer';
import Deck from './components/Deck';
import ErrorPanel from './components/ErrorPanel';
import HistoryPanel from './components/HistoryPanel';
import MixesDrawer from './components/MixesDrawer';
import PresetChips from './components/PresetChips';
import SharedBanner from './components/SharedBanner';
import StatusLine from './components/StatusLine';
import { useHotkeys } from './hooks/useHotkeys';
import { usePrefersReducedMotion } from './hooks/useMediaQuery';
import { useMoodDj } from './hooks/useMoodDj';
import { useSynth } from './audio/useSynth';
import { mixSnippet } from '../shared/mix';
import { mixIdFromLocation } from './lib/mixes';
import { MOODS, type PageMood } from './lib/moods';
import { isMac } from './lib/platform';

const REPO_URL = 'https://github.com/aryan1429/Text-MoodDJ';
const DEFAULT_TITLE = typeof document !== 'undefined' ? document.title : 'Text Mood DJ';

/** Leaves a /mix/:id (or ?mix=) URL without adding a history entry. */
function resetUrl() {
  if (mixIdFromLocation(window.location)) window.history.replaceState(null, '', '/');
}

function focusAtEnd(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.focus();
  const end = el.value.length;
  el.setSelectionRange(end, end);
}

export default function App() {
  const { state, busy, analyze, retry, dismissError, spinTrack, openMix, leaveShared, rememberMix, forgetMix, forgetAllMixes } =
    useMoodDj();
  const { phase, result, resultText, resultSeq, error, shared, origin } = state;
  const synth = useSynth(result, resultSeq, state.controls);
  const [mixesOpen, setMixesOpen] = useState(false);
  const bannerHeadingRef = useRef<HTMLParagraphElement>(null);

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

  // A /mix/:id link (or ?mix= fallback) opens that shared mix once, on load.
  useEffect(() => {
    const id = mixIdFromLocation(window.location);
    if (id) void openMix(id);
  }, [openMix]);

  // The tab title follows the shared mix; a live result returns the URL and title to the app's.
  useEffect(() => {
    if (origin === 'shared' && shared?.status === 'ready' && result) {
      const quote = mixSnippet(resultText, 90);
      // Same wording as the server-rendered <title> (api/_lib/mixPage.ts).
      document.title = quote ? `${MOODS[result.mood].label} mix: “${quote}” · Text Mood DJ` : `${MOODS[result.mood].label} mix · Text Mood DJ`;
    } else if (origin === 'live' && resultSeq > 0) {
      document.title = DEFAULT_TITLE;
      resetUrl();
    }
  }, [origin, shared?.status, result, resultSeq, resultText]);

  const exitShared = useCallback(
    (focus: boolean) => {
      leaveShared();
      resetUrl();
      document.title = DEFAULT_TITLE;
      if (focus) window.requestAnimationFrame(() => focusAtEnd(textareaRef.current));
    },
    [leaveShared],
  );

  /** Remix: the shared words go into the composer, ready to tweak and analyze. */
  const remix = useCallback(() => {
    if (resultText) {
      setText(resultText);
      setSavedDraft(null);
      injectedRef.current = null;
    }
    exitShared(false);
    textareaRef.current?.scrollIntoView({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' });
    window.requestAnimationFrame(() => focusAtEnd(textareaRef.current));
  }, [exitShared, reducedMotion, resultText]);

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
    // A shared mix opens with the banner on top: don't scroll past it.
    if (origin === 'shared') return;
    if (window.matchMedia('(min-width: 1024px)').matches) return;
    const h = deckHeadingRef.current;
    if (!h) return;
    const deck = h.closest('section') ?? h;
    const top = deck.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.6) {
      deck.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
    }
    h.focus({ preventScroll: true });
  }, [resultSeq, reducedMotion, origin]);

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
      // An open <dialog> (Recent mixes) handles its own Esc.
      if (mixesOpen || document.querySelector('dialog[open]')) return false;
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
        mixCount={state.mixes.length}
        mixesOpen={mixesOpen}
        onOpenMixes={() => setMixesOpen(true)}
      />

      {shared && (
        <div className="mx-auto mb-4 max-w-[720px] px-4 sm:px-6 lg:max-w-page lg:px-8">
          <SharedBanner
            shared={shared}
            moodLabel={result && origin === 'shared' ? MOODS[result.mood].label : null}
            onRemix={remix}
            onStartFresh={() => exitShared(true)}
            onListen={seeResult}
            headingRef={bannerHeadingRef}
          />
        </div>
      )}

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
            pipeline={state.pipeline}
            streaming={
              origin === 'live' &&
              !!state.pipeline?.streamed &&
              state.pipeline.stages.validated !== undefined &&
              state.pipeline.stages.done === undefined &&
              (state.track.phase === 'loading' || state.track.phase === 'waking')
            }
            origin={origin}
            sharedId={shared?.status === 'ready' ? shared.id : null}
            onShared={(id, mix) => rememberMix(id, mix, 'shared')}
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
          <span>
            History and recent mixes stay on this device; a shared link carries only what you chose to share. The live mix is
            generated in your browser. Tracks via YouTube, GIFs via GIPHY.
          </span>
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

      <MixesDrawer
        open={mixesOpen}
        onClose={() => setMixesOpen(false)}
        mixes={state.mixes}
        currentId={shared?.status === 'ready' ? shared.id : null}
        onRemove={forgetMix}
        onClear={forgetAllMixes}
      />
    </>
  );
}
