/**
 * GET /api/track?mood=<mood>  -> TrackResponse (shared/schema.ts)
 *
 * Fetches a track for a mood from the legacy backend (8 s timeout). While the
 * free Render server is waking up this answers 503 with retry_after_s so the
 * client can poll; each call returns a fresh random pick ("Spin another").
 */
import { TrackQuerySchema, TrackResponseSchema, type TrackResponse } from '../shared/schema.js';
import { getConfig } from './_lib/env.js';
import { clientIp, errorResponse, json, methodNotAllowed } from './_lib/http.js';
import { LEGACY_TIMEOUT_MS, fetchLegacyTrack } from './_lib/legacy.js';
import { RateLimiter } from './_lib/rateLimit.js';

/** Polling while Render wakes needs ~15 calls a minute; allow bursts of 30. */
const limiter = new RateLimiter({ capacity: 30, refillPerSec: 0.5 });

export async function GET(req: Request): Promise<Response> {
  const rl = limiter.take(clientIp(req));
  if (!rl.ok) {
    return errorResponse(
      429,
      `Too many requests. Try again in ${rl.retryAfterS} s.`,
      { retry_after_s: rl.retryAfterS },
      { 'retry-after': String(rl.retryAfterS) },
    );
  }

  const url = new URL(req.url);
  const query = TrackQuerySchema.safeParse({ mood: url.searchParams.get('mood')?.trim().toLowerCase() });
  if (!query.success) return errorResponse(400, 'mood must be one of the app’s mood labels.');
  const { mood } = query.data;

  try {
    const legacy = await fetchLegacyTrack(getConfig().legacyBase, mood, { timeoutMs: LEGACY_TIMEOUT_MS });
    const payload: TrackResponse = {
      mood,
      track_status: legacy.track ? 'ready' : 'unavailable',
      track: legacy.track,
      meme_url: legacy.meme_url,
      legacy_emotion: legacy.legacy_emotion,
    };
    return json(TrackResponseSchema.parse(payload));
  } catch {
    // Asleep, slow or erroring: tell the client to try again shortly.
    return errorResponse(
      503,
      'The track server is waking up. Try again in a few seconds.',
      { retry_after_s: 3 },
      { 'retry-after': '3' },
    );
  }
}

export function POST(): Response {
  return methodNotAllowed('GET');
}
