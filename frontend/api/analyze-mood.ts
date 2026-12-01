/**
 * POST /api/analyze-mood  { text: string (1..2000) }
 * -> AnalyzeMoodResponse (shared/schema.ts)
 *
 * Mood engine: Groq LLM when GROQ_API_KEY is set, else (or on LLM failure)
 * the deterministic heuristic engine. A track for the mood is fetched from the
 * legacy backend; if it is asleep or slow the analysis returns right away with
 * track_status "pending" and the client fetches GET /api/track?mood= next.
 */
import { AnalyzeMoodRequestSchema, AnalyzeMoodResponseSchema, type AnalyzeMoodResponse } from '../shared/schema.js';
import { runAnalysis } from './_lib/engine.js';
import { getConfig } from './_lib/env.js';
import { BodyError, clientIp, errorResponse, json, methodNotAllowed, readJson } from './_lib/http.js';
import { fetchLegacyTrack, type LegacyTrack } from './_lib/legacy.js';
import { RateLimiter } from './_lib/rateLimit.js';

/** How long the analysis waits for a track before answering without one. */
export const TRACK_GRACE_MS = 2_000;

/** 20-request burst, then one request every 2 s per IP (per warm instance). */
const limiter = new RateLimiter({ capacity: 20, refillPerSec: 0.5 });

export async function POST(req: Request): Promise<Response> {
  const rl = limiter.take(clientIp(req));
  if (!rl.ok) {
    return errorResponse(
      429,
      `Too many requests. Try again in ${rl.retryAfterS} s.`,
      { retry_after_s: rl.retryAfterS },
      { 'retry-after': String(rl.retryAfterS) },
    );
  }

  let body: unknown;
  try {
    body = await readJson(req);
  } catch (err) {
    if (err instanceof BodyError) return errorResponse(err.status, err.message);
    return errorResponse(400, 'Could not read the request body.');
  }
  const parsed = AnalyzeMoodRequestSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(400, parsed.error.issues[0]?.message ?? 'Invalid request.');
  }
  const { text } = parsed.data;
  const config = getConfig();

  const result = await runAnalysis(text, config);

  // Track lookup with a short grace period; never blocks the analysis for long.
  const controller = new AbortController();
  let track: LegacyTrack | null = null;
  let graceTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    track = await Promise.race([
      fetchLegacyTrack(config.legacyBase, result.analysis.mood, { signal: controller.signal }),
      new Promise<null>((resolve) => {
        graceTimer = setTimeout(() => resolve(null), TRACK_GRACE_MS);
      }),
    ]);
  } catch {
    // A failed lookup is reported as "pending": the client retries via GET /api/track.
  } finally {
    clearTimeout(graceTimer);
    // The request already reached Render (which starts waking it); stop waiting for it.
    if (!track) controller.abort();
  }

  const payload: AnalyzeMoodResponse = {
    ...result.analysis,
    engine: result.engine,
    ...(result.model ? { model: result.model } : {}),
    latency_ms: result.latency_ms,
    cached: result.cached,
    track_status: track ? (track.track ? 'ready' : 'unavailable') : 'pending',
    track: track?.track ?? null,
    meme_url: track?.meme_url ?? null,
    legacy_emotion: track?.legacy_emotion ?? null,
  };

  const out = AnalyzeMoodResponseSchema.safeParse(payload);
  if (!out.success) return errorResponse(500, 'The mood engine produced an invalid result.');
  return json(out.data, 200, { 'x-mood-engine': result.engine });
}

export function GET(): Response {
  return methodNotAllowed('POST');
}
