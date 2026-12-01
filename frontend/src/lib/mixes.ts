/**
 * Client side of shareable mixes: building the share payload and the JSON
 * export from what is on screen, reading a /mix/:id route (and the mix the
 * server injected into the page), and the "Recent mixes" list kept in
 * localStorage.
 */
import { z } from 'zod';
import { MOOD_KEYS, normalizeMood, type MoodKey } from '../../shared/constants';
import {
  GetMixResponseSchema,
  MIX_ID_MAX_LENGTH,
  MIX_STATE_VERSION,
  expandMixTrack,
  mixIdKind,
  mixSnippet,
  normalizeMixState,
  type CreateMixRequest,
  type GetMixResponse,
  type MixControls,
  type MixExport,
  type MixState,
  type MixTrack,
} from '../../shared/mix';
import type { AnalyzeMoodResponse, Track } from '../api';
import { decodeEntities, youtubeId } from './text';

/** The mood fields of a result, as stored in a mix. */
function analysisOf(r: AnalyzeMoodResponse): MixState['analysis'] {
  return {
    mood: r.mood,
    valence: r.valence,
    energy: r.energy,
    tempo_bpm: r.tempo_bpm,
    key_scale: r.key_scale,
    genre_tags: r.genre_tags,
    synth_preset: r.synth_preset,
    reasoning_summary: r.reasoning_summary,
    signals: r.signals,
    engine: r.engine,
    ...(r.model ? { model: r.model.slice(0, 80) } : {}),
  };
}

/** A legacy track reduced to what a mix keeps (entities decoded, URLs dropped). */
export function mixTrackOf(track: Track | null | undefined): MixTrack | null {
  if (!track) return null;
  const name = decodeEntities(track.track_name).trim().slice(0, 300);
  if (!name) return null;
  return {
    track_name: name,
    artist: decodeEntities(track.artist).trim().slice(0, 200),
    video_id: youtubeId(track.video_id, track.embed_url),
  };
}

export type ShareInput = {
  result: AnalyzeMoodResponse;
  text: string | null;
  track: Track | null;
  controls: MixControls | null;
  includeText: boolean;
};

export function buildCreateMixRequest(input: ShareInput): CreateMixRequest {
  return {
    text: input.includeText ? input.text : null,
    analysis: analysisOf(input.result),
    track: mixTrackOf(input.track),
    controls: input.controls,
  };
}

/** The mix exactly as a share link would restore it (used by Export JSON). */
export function buildMixState(input: ShareInput, now = new Date()): MixState {
  return normalizeMixState({
    v: MIX_STATE_VERSION,
    text: input.includeText && input.text ? input.text : null,
    analysis: analysisOf(input.result),
    controls: input.controls,
    track: mixTrackOf(input.track),
    created_at: now.toISOString(),
  });
}

export function buildExport(mix: MixState, link: { id: string; url: string } | null, now = new Date()): MixExport {
  return {
    format: 'text-mood-dj.mix',
    format_version: 1,
    exported_at: now.toISOString(),
    id: link?.id ?? null,
    url: link?.url ?? null,
    mix,
  };
}

/** Saves a JSON file (Blob + temporary <a download>). */
export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function exportFilename(mix: MixState): string {
  // The viewer's calendar day (created_at is UTC: just after midnight in India it is still "yesterday").
  const d = new Date(mix.created_at);
  const day = Number.isNaN(d.getTime())
    ? mix.created_at.slice(0, 10)
    : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `text-mood-dj-${mix.analysis.mood}-${mix.analysis.tempo_bpm}bpm-${day}.json`;
}

/** Rebuilds a full analysis response from a shared mix, so every view renders it like a live result. */
export function resultFromMix(mix: MixState): AnalyzeMoodResponse {
  const { engine, model, ...analysis } = mix.analysis;
  return {
    ...analysis,
    engine,
    ...(model ? { model } : {}),
    latency_ms: 0,
    cached: true,
    track_status: mix.track ? 'ready' : 'unavailable',
    track: mix.track ? expandMixTrack(mix.track) : null,
    meme_url: null,
    legacy_emotion: null,
  };
}

/* ------------------------------------------------------------------------ */
/* Routing                                                                  */
/* ------------------------------------------------------------------------ */

/** The mix id in /mix/:id or ?mix=:id, if any (shape-checked, not decoded). */
export function mixIdFromLocation(loc: Pick<Location, 'pathname' | 'search'>): string | null {
  const m = /^\/mix\/([^/]+)\/?$/.exec(loc.pathname);
  let raw = m?.[1] ?? new URLSearchParams(loc.search).get('mix');
  if (!raw) return null;
  try {
    raw = decodeURIComponent(raw);
  } catch {
    return null;
  }
  return raw.length <= MIX_ID_MAX_LENGTH ? raw : null;
}

/** True when the id has a valid shape (a damaged link is reported without a request). */
export const isMixIdShape = (id: string) => mixIdKind(id) !== null;

/** Reads (and validates) the mix the /mix/:id function embedded in the page. */
export function readInjectedMix(id: string, doc: Document = document): GetMixResponse | null {
  const el = doc.getElementById('tmd-mix');
  if (!el?.textContent) return null;
  try {
    const parsed = GetMixResponseSchema.safeParse(JSON.parse(el.textContent));
    return parsed.success && parsed.data.id === id ? parsed.data : null;
  } catch {
    return null;
  }
}

const InjectedMixErrorSchema = z.object({ id: z.string(), status: z.number().int(), detail: z.string().min(1).max(300) });

/** The reason a /mix/:id page could not show its mix (400 / 404), when the server embedded one. */
export function readInjectedMixError(id: string, doc: Document = document): string | null {
  const el = doc.getElementById('tmd-mix-error');
  if (!el?.textContent) return null;
  try {
    const parsed = InjectedMixErrorSchema.safeParse(JSON.parse(el.textContent));
    return parsed.success && parsed.data.id === id ? parsed.data.detail : null;
  } catch {
    return null;
  }
}

export function mixPath(id: string): string {
  return `/mix/${encodeURIComponent(id)}`;
}

/* ------------------------------------------------------------------------ */
/* Recent mixes (this device only)                                          */
/* ------------------------------------------------------------------------ */

export const RECENT_MIXES_KEY = 'tmd.mixes.v1';
export const RECENT_MIXES_MAX = 20;

const RecentMixSchema = z.object({
  id: z.string().min(1).max(MIX_ID_MAX_LENGTH),
  /** "shared": you made the link; "opened": someone's link you opened. */
  kind: z.enum(['shared', 'opened']),
  mood: z.enum(MOOD_KEYS),
  snippet: z.string().max(200),
  tempo_bpm: z.number().int(),
  key_scale: z.string().max(16),
  saved_at: z.string(),
});
export type RecentMix = z.infer<typeof RecentMixSchema>;

export function recentFromMix(id: string, mix: MixState, kind: RecentMix['kind'], at = new Date()): RecentMix {
  return {
    id,
    kind,
    mood: mix.analysis.mood,
    snippet: mixSnippet(mix.text, 140),
    tempo_bpm: mix.controls?.bpm ?? mix.analysis.tempo_bpm, // what the link plays
    key_scale: mix.analysis.key_scale,
    saved_at: at.toISOString(),
  };
}

export function loadRecentMixes(): RecentMix[] {
  try {
    const raw = window.localStorage.getItem(RECENT_MIXES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((v) => RecentMixSchema.safeParse(v))
      .filter((r) => r.success)
      .map((r) => ({ ...r.data, mood: normalizeMood(r.data.mood) as MoodKey }))
      .slice(0, RECENT_MIXES_MAX);
  } catch {
    return [];
  }
}

function saveRecentMixes(items: RecentMix[]) {
  try {
    window.localStorage.setItem(RECENT_MIXES_KEY, JSON.stringify(items));
  } catch {
    // Storage blocked or full: the list just won't persist.
  }
}

/** Adds or moves a mix to the top. A mix you shared stays "shared" even when reopened. */
export function addRecentMix(items: RecentMix[], entry: RecentMix): RecentMix[] {
  const prev = items.find((m) => m.id === entry.id);
  const merged = prev?.kind === 'shared' ? { ...entry, kind: 'shared' as const } : entry;
  const next = [merged, ...items.filter((m) => m.id !== entry.id)].slice(0, RECENT_MIXES_MAX);
  saveRecentMixes(next);
  return next;
}

export function removeRecentMix(items: RecentMix[], id: string): RecentMix[] {
  const next = items.filter((m) => m.id !== id);
  saveRecentMixes(next);
  return next;
}

export function clearRecentMixes(): RecentMix[] {
  saveRecentMixes([]);
  return [];
}
