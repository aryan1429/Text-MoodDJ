/**
 * POST /api/analyze-mood  { text: string (1..2000) }
 *
 *   Accept: application/json  -> AnalyzeMoodResponse (shared/schema.ts)
 *   Accept: text/event-stream -> SSE stages (shared/stream.ts):
 *        received -> cache-hit | analyzing -> validated -> track -> done
 *
 * Mood engine: Groq LLM when GROQ_API_KEY is set, else (or on LLM failure)
 * the deterministic heuristic engine. Results are cached by
 * sha256(engine version + normalised text): `cached: true` and `X-Cache: HIT`
 * on a hit. A track for the mood is fetched from the legacy backend; if it is
 * asleep or slow the analysis answers without one (track_status "pending")
 * and the client polls GET /api/track?mood=.
 *
 * Rate limit: 20 analyses per minute per IP (429 + Retry-After).
 */
import { AnalyzeMoodRequestSchema, AnalyzeMoodResponseSchema, type AnalyzeMoodResponse } from '../shared/schema.js';
import { formatSse, type StreamEventName } from '../shared/stream.js';
import { computeAnalysis, lookupAnalysis, plannedEngine } from './_lib/engine.js';
import { getConfig } from './_lib/env.js';
import { BodyError, errorResponse, json, methodNotAllowed, readJson } from './_lib/http.js';
import { fetchLegacyTrack, type LegacyTrack } from './_lib/legacy.js';
import { rateLimit, wantsEventStream } from './_lib/middleware.js';
import { POLICIES } from './_lib/rateLimit.js';
import { getStore } from './_lib/store/index.js';

/** How long a JSON analysis waits for a track before answering without one. */
export const TRACK_GRACE_MS = 2_000;
/** Streaming already shows the result at `validated`, so it can wait longer for the track. */
export const TRACK_GRACE_STREAM_MS = 5_000;

async function lookupTrack(base: string, mood: AnalyzeMoodResponse['mood'], graceMs: number, signal?: AbortSignal): Promise<LegacyTrack | null> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  let track: LegacyTrack | null = null;
  let graceTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    track = await Promise.race([
      fetchLegacyTrack(base, mood, { signal: controller.signal }),
      new Promise<null>((resolve) => {
        graceTimer = setTimeout(() => resolve(null), graceMs);
      }),
    ]);
  } catch {
    // A failed lookup is reported as "pending": the client retries via GET /api/track.
  } finally {
    clearTimeout(graceTimer);
    signal?.removeEventListener('abort', onAbort);
    // The request already reached Render (which starts it waking); stop waiting for it.
    if (!track) controller.abort();
  }
  return track;
}

function withTrack(base: AnalyzeMoodResponse, track: LegacyTrack | null): AnalyzeMoodResponse {
  return {
    ...base,
    track_status: track ? (track.track ? 'ready' : 'unavailable') : 'pending',
    track: track?.track ?? null,
    meme_url: track?.meme_url ?? null,
    legacy_emotion: track?.legacy_emotion ?? null,
  };
}

export async function POST(req: Request): Promise<Response> {
  const config = getConfig();
  const store = getStore(config);

  const rl = await rateLimit(req, store, POLICIES.analyze);
  if (rl.blocked) return rl.blocked;

  let body: unknown;
  try {
    body = await readJson(req);
  } catch (err) {
    if (err instanceof BodyError) return errorResponse(err.status, err.message, {}, rl.headers);
    return errorResponse(400, 'Could not read the request body.', {}, rl.headers);
  }
  const parsed = AnalyzeMoodRequestSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(400, parsed.error.issues[0]?.message ?? 'Invalid request.', {}, rl.headers);
  }
  const { text } = parsed.data;

  const started = performance.now();
  const elapsed = () => Math.max(0, Math.round(performance.now() - started));
  const hit = await lookupAnalysis(text, config, store);
  const headers = { ...rl.headers, 'x-cache': hit ? 'HIT' : 'MISS' };

  const analyze = async () => {
    const value = hit ?? (await computeAnalysis(text, config, store));
    const base: AnalyzeMoodResponse = {
      ...value.analysis,
      engine: value.engine,
      ...(value.model ? { model: value.model } : {}),
      latency_ms: elapsed(),
      cached: !!hit,
      track_status: 'pending',
      track: null,
      meme_url: null,
      legacy_emotion: null,
    };
    return AnalyzeMoodResponseSchema.parse(base);
  };

  if (!wantsEventStream(req)) {
    let base: AnalyzeMoodResponse;
    try {
      base = await analyze();
    } catch {
      return errorResponse(500, 'The mood engine produced an invalid result.', {}, headers);
    }
    const track = await lookupTrack(config.legacyBase, base.mood, TRACK_GRACE_MS, req.signal);
    const out = AnalyzeMoodResponseSchema.safeParse(withTrack(base, track));
    if (!out.success) return errorResponse(500, 'The mood engine produced an invalid result.', {}, headers);
    return json(out.data, 200, { ...headers, 'x-mood-engine': out.data.engine });
  }

  // Server-sent events: one frame per stage.
  const encoder = new TextEncoder();
  const abort = new AbortController();
  req.signal?.addEventListener('abort', () => abort.abort(), { once: true });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: StreamEventName, data: unknown) => {
        if (closed || abort.signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(formatSse(event, data)));
        } catch {
          closed = true;
        }
      };
      try {
        send('received', { chars: text.length });
        if (hit) send('cache-hit', { engine: hit.engine });
        else {
          const plan = plannedEngine(text, config);
          send('analyzing', { engine: plan.engine, ...(plan.model ? { model: plan.model } : {}) });
        }
        const base = await analyze();
        send('validated', base);
        const track = await lookupTrack(config.legacyBase, base.mood, TRACK_GRACE_STREAM_MS, abort.signal);
        const done = AnalyzeMoodResponseSchema.parse(withTrack(base, track));
        send('track', {
          track_status: done.track_status,
          track: done.track,
          meme_url: done.meme_url,
          legacy_emotion: done.legacy_emotion,
        });
        send('done', done);
      } catch {
        send('error', { status: 500, detail: 'The mood engine produced an invalid result.' });
      } finally {
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed or cancelled
        }
      }
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      ...headers,
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
      'x-content-type-options': 'nosniff',
    },
  });
}

export function GET(): Response {
  return methodNotAllowed('POST');
}
