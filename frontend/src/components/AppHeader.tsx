import type { EngineInfo, ServerState } from '../hooks/useMoodDj';
import { ChevronIcon, StackIcon, WaveMark } from './Icons';

const SERVER_LABEL: Record<ServerState, { short: string; long: string }> = {
  connecting: { short: 'Connecting', long: 'Connecting…' },
  waking: { short: 'Waking', long: 'Waking up' },
  online: { short: 'Online', long: 'Online' },
  offline: { short: 'Offline', long: 'Offline' },
};

type Props = {
  server: ServerState;
  engines: EngineInfo;
  howOpen: boolean;
  onToggleHow: () => void;
  modKey: string;
  mixCount: number;
  mixesOpen: boolean;
  onOpenMixes: () => void;
};

export default function AppHeader({ server, engines, howOpen, onToggleHow, modKey, mixCount, mixesOpen, onOpenMixes }: Props) {
  const label = SERVER_LABEL[server];
  const engineNow =
    engines == null
      ? null
      : engines.llm
        ? 'Right now the language model is configured, with the lexicon as backup.'
        : 'Right now no language model is configured, so the keyword lexicon answers.';
  return (
    <header>
      <div className="mx-auto flex h-14 max-w-page items-center gap-3 px-4 sm:h-16 sm:px-6 lg:px-8">
        <a
          href="#mood-text"
          className="-ml-1 flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-md px-1 font-display text-[1.125rem] font-bold leading-none tracking-[-0.01em] text-fg"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById('mood-text')?.focus();
          }}
        >
          <span className="text-accent transition-colors" aria-hidden="true">
            <WaveMark size={22} />
          </span>
          Text Mood DJ
        </a>

        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <p
            className="flex min-h-[32px] items-center gap-2 rounded-full border border-line bg-s1 px-3 text-sm text-muted"
            title={`Mood API: ${label.long}${engines ? (engines.llm ? ' · Groq LLM engine' : ' · heuristic engine') : ''}`}
          >
            <span className="lamp" data-state={server} aria-hidden="true" />
            <span className="sr-only">Mood API status: </span>
            <span className="max-[419px]:sr-only sm:hidden">{label.short}</span>
            <span className="hidden sm:inline">{label.long}</span>
          </p>
          <button
            type="button"
            className="btn btn-ghost px-3 text-sm"
            aria-haspopup="dialog"
            aria-expanded={mixesOpen}
            onClick={onOpenMixes}
          >
            <StackIcon size={16} />
            <span className="max-sm:sr-only">Mixes</span>
            {mixCount > 0 && (
              <span className="count max-sm:hidden">
                {mixCount}
                <span className="sr-only"> saved</span>
              </span>
            )}
          </button>
          <button
            type="button"
            className="btn btn-ghost px-3 text-sm"
            aria-expanded={howOpen}
            aria-controls="how-it-works"
            onClick={onToggleHow}
          >
            <span className="hidden sm:inline">How it works</span>
            <span className="sm:hidden">About</span>
            <ChevronIcon size={16} className={`transition-transform duration-base ${howOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      <div id="how-it-works" hidden={!howOpen} className="mx-auto max-w-page px-4 sm:px-6 lg:px-8">
        <section aria-labelledby="how-title" className="panel mb-2 mt-1 grid gap-4 p-4 sm:grid-cols-[1fr_auto] sm:gap-8 sm:p-6">
          <div className="max-w-[68ch]">
            <h2 id="how-title" className="font-display text-[1.125rem] font-semibold text-fg">
              How it works
            </h2>
            <p className="mt-2 text-muted">
              Our server reads your text with one of two engines: a language model hosted on Groq when one is
              configured, or a deterministic keyword lexicon that handles negation (&ldquo;not happy&rdquo;),
              intensifiers and emphasis. Either way you get one of 8 moods plus valence, energy, tempo, key and a synth
              preset; the engine badge says which one answered, and the deck highlights the words that set the mood.
              {engineNow && <> {engineNow}</>}
            </p>
            <p className="mt-2 text-muted">
              Press Play and those numbers drive a synth generated live in your browser. A matching YouTube track comes
              from our original server, which naps when idle and can take up to a minute to wake. Your words are not
              sent to it. History stays on this device.
            </p>
            <p className="mt-2 text-muted">
              <strong className="font-semibold text-fg">Share mix</strong> makes a link that restores this exact mix
              (mood, tempo, knobs and track) for anyone who opens it; untick &ldquo;Include my words&rdquo; to keep your
              text out of the link. <strong className="font-semibold text-fg">Export JSON</strong> saves the same data as a file.
            </p>
          </div>
          <div>
            <h3 className="eyebrow">Shortcuts</h3>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm text-muted">
              <dt>
                <kbd className="kbd">{modKey}</kbd> + <kbd className="kbd">Enter</kbd>
              </dt>
              <dd>Analyze</dd>
              <dt>
                <kbd className="kbd">/</kbd>
              </dt>
              <dd>Jump to the text box</dd>
              <dt>
                <kbd className="kbd">Esc</kbd>
              </dt>
              <dd>Dismiss an error or close panels</dd>
            </dl>
          </div>
        </section>
      </div>
    </header>
  );
}
