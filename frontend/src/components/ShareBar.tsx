import { useEffect, useRef, useState } from 'react';
import type { MixControls, MixState } from '../../shared/mix';
import { createMix, type AnalyzeMoodResponse, type Track } from '../api';
import { mixErrorMessage } from '../lib/errors';
import { buildCreateMixRequest, buildExport, buildMixState, downloadJson, exportFilename, mixPath } from '../lib/mixes';
import { MOODS } from '../lib/moods';
import { isCoarsePointer } from '../lib/platform';
import { DownloadIcon, ShareIcon } from './Icons';
import { useToast } from '../hooks/useToast';

type Props = {
  result: AnalyzeMoodResponse;
  resultText: string | null;
  track: Track | null;
  controls: MixControls;
  /** The shared mix on screen, if any (its link is reused instead of creating a new one). */
  sharedId: string | null;
  busy: boolean;
  onShared: (id: string, mix: MixState) => void;
};

const INCLUDE_KEY = 'tmd.share.includeText';

function readInclude(): boolean {
  try {
    return window.localStorage.getItem(INCLUDE_KEY) !== '0';
  } catch {
    return true;
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Share + Export for the result on screen. Share creates a mix (POST
 * /api/mixes), then opens the native share sheet on touch devices or copies
 * the link elsewhere, with a toast either way. The same mix is not posted
 * twice: an unchanged payload reuses its link.
 */
export default function ShareBar({ result, resultText, track, controls, sharedId, busy, onShared }: Props) {
  const toast = useToast();
  const [includeText, setIncludeText] = useState(readInclude);
  const [sharing, setSharing] = useState(false);
  const last = useRef<{ key: string; id: string; url: string } | null>(null);
  const hasText = !!resultText;

  useEffect(() => {
    try {
      window.localStorage.setItem(INCLUDE_KEY, includeText ? '1' : '0');
    } catch {
      // preference just won't persist
    }
  }, [includeText]);

  const input = { result, text: resultText, track, controls, includeText: includeText && hasText };

  async function share() {
    if (sharing || busy) return;
    const body = buildCreateMixRequest(input);
    const key = JSON.stringify(body);
    setSharing(true);
    try {
      let link = last.current?.key === key ? last.current : null;
      if (!link) {
        const res = await createMix(body);
        link = { key, id: res.id, url: new URL(mixPath(res.id), window.location.origin).href };
        last.current = link;
        onShared(res.id, buildMixState(input));
      }
      const mood = MOODS[result.mood];
      const title = `${mood.label} mix · Text Mood DJ`;
      if (isCoarsePointer() && typeof navigator.share === 'function') {
        try {
          await navigator.share({ title, text: `${mood.label}: ${result.tempo_bpm} BPM in ${result.key_scale}`, url: link.url });
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return; // the user closed the sheet
        }
      }
      const copied = await copyText(link.url);
      toast(
        copied
          ? { tone: 'success', title: 'Link copied', body: 'Anyone with the link hears this exact mix.', action: { label: 'Open the mix page', href: mixPath(link.id) } }
          : { tone: 'info', title: 'Your link is ready', body: link.url, action: { label: 'Open the mix page', href: mixPath(link.id) }, duration: 12_000 },
      );
    } catch (err) {
      toast({ tone: 'error', title: "Couldn't share", body: mixErrorMessage(err, 'share') });
    } finally {
      setSharing(false);
    }
  }

  function exportJson() {
    const mix = buildMixState(input);
    const link = last.current ?? (sharedId ? { id: sharedId, url: new URL(mixPath(sharedId), window.location.origin).href } : null);
    downloadJson(exportFilename(mix), buildExport(mix, link ? { id: link.id, url: link.url } : null));
    toast({ tone: 'success', title: 'Mix exported', body: exportFilename(mix) });
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <button
        type="button"
        className="btn btn-ghost"
        onClick={share}
        aria-disabled={sharing || busy || undefined}
        aria-describedby={hasText ? 'share-text-note' : undefined}
      >
        <ShareIcon size={16} />
        {sharing ? 'Creating link…' : 'Share mix'}
      </button>
      <button type="button" className="btn btn-ghost" onClick={exportJson} aria-disabled={busy || undefined}>
        <DownloadIcon size={16} />
        Export JSON
      </button>
      {hasText && (
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-muted">
          <input type="checkbox" className="check" checked={includeText} onChange={(e) => setIncludeText(e.target.checked)} />
          <span id="share-text-note">Include my words in the link</span>
        </label>
      )}
    </div>
  );
}
