/**
 * Server-to-server proxy to the legacy FastAPI backend on Render (read-only
 * use: GET /api/session, POST /api/analyze). It fetches a YouTube track and a
 * GIPHY GIF for a mood by sending that mood's verified seed text, so:
 *  - the track always matches the mood our engine picked, and
 *  - the user's own words never leave our server.
 * CORS does not apply to server-side calls.
 */
import { z } from 'zod';
import { LEGACY_SEED_TEXT, type MoodKey } from '../../shared/constants.js';
import { TrackSchema, type Track } from '../../shared/schema.js';
import { fetchWithTimeout } from './http.js';

export const LEGACY_TIMEOUT_MS = 8_000;

const SessionSchema = z.object({ session_id: z.string().min(1).max(200) });
const LegacyAnalyzeSchema = z.object({
  emotion: z.string(),
  track: z.unknown().nullish(),
  meme_url: z.string().nullish(),
});

export type LegacyTrack = { track: Track | null; meme_url: string | null; legacy_emotion: string };

const isHttpUrl = (s: string | null | undefined): s is string => {
  if (!s) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
};

/** Keeps only http(s) URLs and trims oversized strings from the legacy payload. */
export function sanitizeTrack(raw: unknown): Track | null {
  const parsed = TrackSchema.safeParse(raw);
  if (!parsed.success) return null;
  const t = parsed.data;
  const url = (s: string | null | undefined) => (isHttpUrl(s) ? s : null);
  const th = t.thumbnail ?? null;
  const thumb = th && (th.startsWith('data:image/svg+xml') || isHttpUrl(th)) ? th : null;
  return {
    track_name: t.track_name.slice(0, 300),
    artist: t.artist.slice(0, 200),
    youtube_url: url(t.youtube_url),
    youtube_music_url: url(t.youtube_music_url),
    embed_url: url(t.embed_url),
    thumbnail: thumb && thumb.length <= 20_000 ? thumb : null,
    video_id: t.video_id && /^[A-Za-z0-9_-]{11}$/.test(t.video_id) ? t.video_id : null,
    published_at: t.published_at ?? null,
  };
}

/** One legacy session per warm instance, shared by all lookups (never a user's session). */
let sessionPromise: Promise<string | null> | null = null;

async function getSession(base: string, timeoutMs: number, signal?: AbortSignal): Promise<string | null> {
  if (!sessionPromise) {
    sessionPromise = fetchWithTimeout(`${base}/api/session`, { headers: { accept: 'application/json' } }, timeoutMs, signal)
      .then(async (res) => {
        if (!res.ok) return null;
        const parsed = SessionSchema.safeParse(await res.json().catch(() => null));
        return parsed.success ? parsed.data.session_id : null;
      })
      .catch(() => null)
      .then((sid) => {
        if (!sid) sessionPromise = null; // retry next time
        return sid;
      });
  }
  return sessionPromise;
}

/** Test hook. */
export function resetLegacySession() {
  sessionPromise = null;
}

/**
 * Looks up a track for `mood` within `timeoutMs` (session + analyze share the budget).
 * Rejects on timeout / network / non-2xx so callers can report "pending".
 */
export async function fetchLegacyTrack(
  base: string,
  mood: MoodKey,
  opts: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<LegacyTrack> {
  const timeoutMs = opts.timeoutMs ?? LEGACY_TIMEOUT_MS;
  const started = Date.now();
  const sid = await getSession(base, timeoutMs, opts.signal);
  const remaining = Math.max(500, timeoutMs - (Date.now() - started));
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };
  if (sid) headers['x-session-id'] = sid;
  const res = await fetchWithTimeout(
    `${base}/api/analyze`,
    { method: 'POST', headers, body: JSON.stringify({ text: LEGACY_SEED_TEXT[mood] }) },
    remaining,
    opts.signal,
  );
  if (!res.ok) {
    await res.text().catch(() => '');
    throw new Error(`Legacy HTTP ${res.status}`);
  }
  const parsed = LegacyAnalyzeSchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new Error('Legacy response has an unexpected shape');
  const memeUrl = parsed.data.meme_url;
  return {
    track: sanitizeTrack(parsed.data.track),
    meme_url: isHttpUrl(memeUrl) ? memeUrl : null,
    legacy_emotion: parsed.data.emotion.slice(0, 40),
  };
}
