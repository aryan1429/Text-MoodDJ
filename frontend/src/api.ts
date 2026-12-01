import axios from 'axios';
import type { MoodKey } from '../shared/constants';
import {
  CreateMixResponseSchema,
  GetMixResponseSchema,
  type CreateMixRequest,
  type CreateMixResponse,
  type GetMixResponse,
} from '../shared/mix';
import {
  AnalyzeMoodResponseSchema,
  HealthResponseSchema,
  TrackResponseSchema,
  type AnalyzeMoodResponse,
  type HealthResponse,
  type TrackResponse,
} from '../shared/schema';
import { createSseParser, parseStreamEvent, type StreamEvent } from '../shared/stream';

export type { AnalyzeMoodResponse, HealthResponse, TrackResponse } from '../shared/schema';
export type { Track } from '../shared/schema';
export type { StreamEvent } from '../shared/stream';

/**
 * The mood API lives next to the app (Vercel functions in /api), so the
 * default base is same-origin. VITE_MOOD_API_BASE can point a local build at
 * a deployed API.
 */
const API_BASE = (import.meta.env.VITE_MOOD_API_BASE ?? '').replace(/\/+$/, '');

/** Hard backstop for hung sockets; the hook applies its own timeouts first. */
const NETWORK_TIMEOUT_MS = 40_000;

export const api = axios.create({
  baseURL: `${API_BASE}/api`,
  timeout: NETWORK_TIMEOUT_MS,
});

/** The server answered, but not with the shape the shared schema promises. */
export class ResponseShapeError extends Error {
  constructor(endpoint: string) {
    super(`Unexpected response from ${endpoint}`);
    this.name = 'ResponseShapeError';
  }
}

/** A non-2xx answer from a fetch()-based call (the streaming analysis). Mirrors axios' error shape. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly data: unknown,
    readonly retryAfter: string | null,
  ) {
    super(`HTTP ${status}`);
    this.name = 'HttpError';
  }
}

/** fetch() could not reach the server at all. */
export class NetworkError extends Error {
  constructor() {
    super('Network error');
    this.name = 'NetworkError';
  }
}

function parse<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } }, data: unknown, endpoint: string): T {
  const r = schema.safeParse(data);
  if (!r.success) throw new ResponseShapeError(endpoint);
  return r.data;
}

export async function analyzeMood(text: string, signal?: AbortSignal): Promise<AnalyzeMoodResponse> {
  const res = await api.post('/analyze-mood', { text }, { signal });
  return parse(AnalyzeMoodResponseSchema, res.data, '/api/analyze-mood');
}

const canStream = () =>
  typeof fetch === 'function' && typeof ReadableStream === 'function' && typeof TextDecoder === 'function';

/**
 * Analysis with staged progress: asks for server-sent events and reports each
 * stage through `onEvent` (received, cache-hit | analyzing, validated, track,
 * done). Falls back to the plain JSON call when streams are unavailable, when
 * the server (or a proxy) answers with JSON, or when the stream breaks before
 * the result was validated.
 */
export async function analyzeMoodStream(
  text: string,
  onEvent: (e: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<AnalyzeMoodResponse> {
  if (!canStream()) return analyzeMood(text, signal);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/analyze-mood`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream, application/json;q=0.9' },
      body: JSON.stringify({ text }),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new NetworkError();
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new HttpError(res.status, data, res.headers.get('retry-after'));
  }
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('text/event-stream') || !res.body) {
    return parse(AnalyzeMoodResponseSchema, await res.json().catch(() => null), '/api/analyze-mood');
  }

  // Written from the parser callback (an object, so TypeScript does not narrow the fields to null).
  const got: { validated: AnalyzeMoodResponse | null; done: AnalyzeMoodResponse | null; failure: HttpError | null } = {
    validated: null,
    done: null,
    failure: null,
  };
  const parser = createSseParser((raw) => {
    const e = parseStreamEvent(raw);
    if (!e) return;
    if (e.event === 'validated') got.validated = e.data;
    if (e.event === 'done') got.done = e.data;
    if (e.event === 'error') got.failure = new HttpError(e.data.status, { detail: e.data.detail, retry_after_s: e.data.retry_after_s }, null);
    onEvent(e);
  });

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      parser.feed(decoder.decode(value, { stream: true }));
      if (got.done || got.failure) break;
    }
    parser.end();
  } catch (err) {
    if (signal?.aborted) throw err;
    // The stream broke. A validated result is still good; otherwise ask again as JSON.
    if (!got.validated) return analyzeMood(text, signal);
  } finally {
    reader.cancel().catch(() => {});
  }
  if (got.failure) throw got.failure;
  const result = got.done ?? got.validated;
  if (!result) throw new ResponseShapeError('/api/analyze-mood');
  return result;
}

export async function fetchTrack(mood: MoodKey, signal?: AbortSignal): Promise<TrackResponse> {
  const res = await api.get('/track', { params: { mood }, signal, timeout: 12_000 });
  return parse(TrackResponseSchema, res.data, '/api/track');
}

export async function health(): Promise<HealthResponse> {
  const res = await api.get('/health', { timeout: 15_000 });
  return parse(HealthResponseSchema, res.data, '/api/health');
}

export async function createMix(body: CreateMixRequest): Promise<CreateMixResponse> {
  const res = await api.post('/mixes', body, { timeout: 15_000 });
  return parse(CreateMixResponseSchema, res.data, '/api/mixes');
}

export async function getMix(id: string, signal?: AbortSignal): Promise<GetMixResponse> {
  const res = await api.get(`/mixes/${encodeURIComponent(id)}`, { signal, timeout: 15_000 });
  return parse(GetMixResponseSchema, res.data, '/api/mixes/:id');
}
