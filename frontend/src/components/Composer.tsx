import { useLayoutEffect, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import { TEXT_MAX } from '../../shared/constants';
import type { Phase } from '../hooks/useMoodDj';
import Equalizer from './Equalizer';
import { AlertIcon } from './Icons';

const MAX_CHARS = TEXT_MAX;
const SOFT_LIMIT = TEXT_MAX - 200;

type Props = {
  value: string;
  onChange: (v: string) => void;
  onSubmit: (text: string) => void;
  phase: Phase;
  invalid: boolean;
  onInvalid: () => void;
  /** Text that produced the result currently on screen. */
  resultText: string | null;
  modKey: string;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
};

export default function Composer({
  value,
  onChange,
  onSubmit,
  phase,
  invalid,
  onInvalid,
  resultText,
  modKey,
  textareaRef,
}: Props) {
  const busy = phase === 'analyzing' || phase === 'waking';
  const trimmed = value.trim();
  const empty = trimmed.length === 0;
  const count = value.length;

  // Auto-grow from the CSS min height up to ~10 rows.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const line = parseFloat(getComputedStyle(el).lineHeight) || 28;
    const max = line * 10 + 26;
    el.style.height = `${Math.min(el.scrollHeight + 2, max)}px`;
    el.style.overflowY = el.scrollHeight + 2 > max ? 'auto' : 'hidden';
  }, [value, textareaRef]);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    if (empty) {
      onInvalid();
      textareaRef.current?.focus();
      return;
    }
    onSubmit(trimmed);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  // Once the text on screen already has a result, the deck's Play button is the
  // next step, so the CTA drops to the ghost style instead of competing with it.
  const sameAsResult = !busy && !!resultText && trimmed === resultText;
  let label = 'Analyze mood';
  if (phase === 'analyzing') label = 'Analyzing…';
  else if (phase === 'waking') label = 'Still analyzing…';
  else if (sameAsResult) label = 'Analyze again';

  const describedBy = ['mood-hint', 'mood-count', invalid ? 'mood-error' : null].filter(Boolean).join(' ');

  return (
    <form onSubmit={submit} noValidate aria-label="Analyze your mood">
      <h2 className="font-display text-[1.25rem] font-semibold leading-[1.3] tracking-[-0.01em] text-fg lg:text-[1.375rem]">
        <label htmlFor="mood-text">How are you feeling?</label>
      </h2>
      <p className="mt-1 hidden text-sm text-muted sm:block">Describe your mood, paste lyrics, or pick an example below.</p>

      <textarea
        id="mood-text"
        ref={textareaRef}
        className="field mt-3 min-h-[8.5rem] lg:min-h-[10rem]"
        rows={4}
        maxLength={MAX_CHARS}
        enterKeyHint="send"
        spellCheck
        placeholder="Describe your mood, paste lyrics, or write a few lines about your day…"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
      />

      {invalid && (
        <p id="mood-error" className="mt-2 flex items-center gap-2 text-sm font-medium text-danger">
          <AlertIcon size={16} />
          Type a few words first.
        </p>
      )}

      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-stretch">
        <div className="flex flex-1 items-center justify-between gap-4">
          <p id="mood-hint" className="meta whitespace-nowrap coarse:hidden">
            <kbd className="kbd">{modKey}</kbd> + <kbd className="kbd">Enter</kbd> to analyze
          </p>
          <p
            id="mood-count"
            className={`meta ml-auto whitespace-nowrap ${count >= SOFT_LIMIT ? '!text-accent-fg' : ''}`}
            aria-live="off"
          >
            <span className="sr-only">Characters used: </span>
            {count} / {MAX_CHARS}
          </p>
          <span className="sr-only" aria-live="polite">
            {count >= SOFT_LIMIT ? `${MAX_CHARS - count} characters left` : ''}
          </span>
        </div>

        <button
          type="submit"
          className={`btn ${sameAsResult ? 'btn-ghost min-h-[48px]' : 'btn-primary'} w-full sm:w-auto sm:min-w-[180px] lg:w-full`}
          // Only a request in flight makes it inert. An empty field keeps the button at full
          // strength: pressing it shows the inline "Type a few words first." message.
          aria-disabled={busy || undefined}
        >
          {busy && <Equalizer />}
          <span>{label}</span>
        </button>
      </div>
    </form>
  );
}
