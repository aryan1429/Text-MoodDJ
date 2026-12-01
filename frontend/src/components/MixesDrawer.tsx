import { useEffect, useRef, useState } from 'react';
import { mixPath, type RecentMix } from '../lib/mixes';
import { MOODS } from '../lib/moods';
import { formatAbsolute, formatRelative, parseServerTime } from '../lib/time';
import { CloseIcon, CopyIcon, TrashIcon } from './Icons';
import { useToast } from '../hooks/useToast';

type Props = {
  open: boolean;
  onClose: () => void;
  mixes: RecentMix[];
  /** The mix on screen (marked "Now open"). */
  currentId: string | null;
  onRemove: (id: string) => void;
  onClear: () => void;
};

/**
 * Recent mixes: links you shared or opened, kept on this device. A native
 * modal <dialog> gives focus containment, Esc to close and an inert page;
 * it is a side drawer on wide screens and a bottom sheet on phones (CSS).
 */
export default function MixesDrawer({ open, onClose, mixes, currentId, onRemove, onClear }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const toast = useToast();
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  async function copyLink(id: string) {
    const url = new URL(mixPath(id), window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      toast({ tone: 'success', title: 'Link copied' });
    } catch {
      toast({ tone: 'info', title: 'Copy this link', body: url, duration: 12_000 });
    }
  }

  const now = Date.now();
  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-labelledby="mixes-title"
      onClose={() => {
        setConfirmClear(false);
        onClose();
      }}
      onCancel={() => setConfirmClear(false)}
      // Click on the backdrop (the dialog element itself, outside its content) closes it.
      onClick={(e) => {
        if (e.target === ref.current) ref.current?.close();
      }}
    >
      <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
        <span className="sheet-handle" />
      </div>
      <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5 sm:py-4">
        <div>
          <h2 id="mixes-title" className="font-display text-[1.25rem] font-semibold leading-tight text-fg">
            Recent mixes
          </h2>
          <p className="meta mt-1">Links you shared or opened, saved on this device only.</p>
        </div>
        <button type="button" className="btn btn-ghost h-11 w-11 shrink-0 px-0" onClick={() => ref.current?.close()} aria-label="Close recent mixes">
          <CloseIcon size={18} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2 sm:px-3">
        {mixes.length === 0 ? (
          <p className="px-2 py-6 text-sm text-muted">
            No mixes yet. Analyze some text, then press <strong className="font-semibold text-fg">Share mix</strong> to get a link
            you can send. Mixes you share or open show up here.
          </p>
        ) : (
          <ul className="grid gap-1">
            {mixes.map((m) => {
              const mood = MOODS[m.mood];
              const date = parseServerTime(m.saved_at);
              const current = m.id === currentId;
              return (
                <li key={m.id} data-mood-scope={m.mood} className="group relative flex items-stretch gap-1 rounded-md hover:bg-s2">
                  {current && <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-[var(--m)]" aria-hidden="true" />}
                  <a
                    href={mixPath(m.id)}
                    aria-current={current ? 'page' : undefined}
                    className="grid min-h-[56px] min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 rounded-md px-3 py-2.5"
                  >
                    <span className="dot" aria-hidden="true" />
                    <span className="flex min-w-0 items-baseline gap-2">
                      <span className="text-sm font-semibold text-[var(--m-text)]">{mood.label}</span>
                      <span className="metric truncate text-xs text-muted">
                        {m.tempo_bpm} BPM · {m.key_scale}
                      </span>
                    </span>
                    <span className="col-start-2 line-clamp-2 text-sm text-muted wrap-anywhere">
                      {m.snippet ? `“${m.snippet}”` : <em className="not-italic text-subtle">Words kept private</em>}
                    </span>
                    <span className="meta col-start-2">
                      {m.kind === 'shared' ? 'You shared' : 'Opened'} ·{' '}
                      <time dateTime={m.saved_at} title={formatAbsolute(date)}>
                        {formatRelative(date, now)}
                      </time>
                      {current && ' · now open'}
                    </span>
                  </a>
                  <div className="flex shrink-0 flex-col justify-center pr-1">
                    <button
                      type="button"
                      className="btn btn-text h-11 w-11 min-h-0 px-0 text-muted"
                      onClick={() => void copyLink(m.id)}
                      aria-label={`Copy link to the ${mood.label} mix`}
                    >
                      <CopyIcon size={16} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-text h-11 w-11 min-h-0 px-0 text-muted"
                      onClick={() => onRemove(m.id)}
                      aria-label={`Remove the ${mood.label} mix from this list`}
                    >
                      <TrashIcon size={16} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {mixes.length > 0 && (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 sm:px-5">
          <span className="meta">
            {mixes.length} {mixes.length === 1 ? 'mix' : 'mixes'} · links keep working after you remove them here
          </span>
          {confirmClear ? (
            <span className="flex items-center gap-1">
              <button type="button" className="btn btn-ghost border-danger text-sm" onClick={() => { onClear(); setConfirmClear(false); }}>
                Clear all
              </button>
              <button type="button" className="btn btn-text text-sm text-muted" onClick={() => setConfirmClear(false)}>
                Keep
              </button>
            </span>
          ) : (
            <button type="button" className="btn btn-text text-sm text-muted" onClick={() => setConfirmClear(true)}>
              Clear list
            </button>
          )}
        </footer>
      )}
    </dialog>
  );
}
