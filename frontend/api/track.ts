/**
 * GET /api/track?mood=<mood>  -> TrackResponse (shared/schema.ts)
 *
 * Fetches a track for a mood from the legacy backend (8 s timeout). While the
 * free Render server is waking up this answers 503 with retry_after_s so the
 * client can poll; each call returns a fresh random pick ("Spin another").
 * Rate limit: 40 lookups per minute per IP (in memory; polling needs ~24).
 */
import { TrackQuerySchema, TrackResponseSchema, type TrackResponse } from '../shared/schema.js';
import { getConfig } from './_lib/env.js';
import { errorResponse, json, methodNotAllowed } from './_lib/http.js';
import { LEGACY_TIMEOUT_MS, fetchLegacyTrack } from './_lib/legacy.js';
import { rateLimit } from './_lib/middleware.js';
import { POLICIES } from './_lib/rateLimit.js';
import { getStore } from './_lib/store/index.js';

export async function GET(req: Request): Promise<Response> {
  const config = getConfig();
  const rl = await rateLimit(req, getStore(config), POLICIES.track);
  if (rl.blocked) return rl.blocked;

  const url = new URL(req.url);
  const query = TrackQuerySchema.safeParse({ mood: url.searchParams.get('mood')?.trim().toLowerCase() });
  if (!query.success) return errorResponse(400, 'mood must be one of the app’s mood labels.', {}, rl.headers);
  const { mood } = query.data;

  try {
    const legacy = await fetchLegacyTrack(config.legacyBase, mood, { timeoutMs: LEGACY_TIMEOUT_MS });
    const payload: TrackResponse = {
      mood,
      track_status: legacy.track ? 'ready' : 'unavailable',
      track: legacy.track,
      meme_url: legacy.meme_url,
      legacy_emotion: legacy.legacy_emotion,
    };
    return json(TrackResponseSchema.parse(payload), 200, rl.headers);
  } catch {
    // Asleep, slow or erroring: tell the client to try again shortly.
    return errorResponse(
      503,
      'The track server is waking up. Try again in a few seconds.',
      { retry_after_s: 3 },
      { ...rl.headers, 'retry-after': '3' },
    );
  }
}

export function POST(): Response {
  return methodNotAllowed('GET');
}
