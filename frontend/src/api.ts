import axios from 'axios';
import type { MoodKey } from '../shared/constants';
import {
  AnalyzeMoodResponseSchema,
  HealthResponseSchema,
  TrackResponseSchema,
  type AnalyzeMoodResponse,
  type HealthResponse,
  type TrackResponse,
} from '../shared/schema';

export type { AnalyzeMoodResponse, HealthResponse, TrackResponse } from '../shared/schema';
export type { Track } from '../shared/schema';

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

function parse<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } }, data: unknown, endpoint: string): T {
  const r = schema.safeParse(data);
  if (!r.success) throw new ResponseShapeError(endpoint);
  return r.data;
}

export async function analyzeMood(text: string, signal?: AbortSignal): Promise<AnalyzeMoodResponse> {
  const res = await api.post('/analyze-mood', { text }, { signal });
  return parse(AnalyzeMoodResponseSchema, res.data, '/api/analyze-mood');
}

export async function fetchTrack(mood: MoodKey, signal?: AbortSignal): Promise<TrackResponse> {
  const res = await api.get('/track', { params: { mood }, signal, timeout: 12_000 });
  return parse(TrackResponseSchema, res.data, '/api/track');
}

export async function health(): Promise<HealthResponse> {
  const res = await api.get('/health', { timeout: 15_000 });
  return parse(HealthResponseSchema, res.data, '/api/health');
}
