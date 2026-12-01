import { z } from 'zod';
import { EngineSchema, MoodAnalysisSchema } from '../../../shared/schema.js';
import type { MixState, MixStorage } from '../../../shared/mix.js';
import type { RateLimitPolicy, RateLimitResult } from '../rateLimit.js';

/** What the analysis cache keeps per key (validated again on every read). */
export const CachedAnalysisSchema = z.object({
  analysis: MoodAnalysisSchema,
  engine: EngineSchema,
  model: z.string().optional(),
});
export type CachedAnalysis = z.infer<typeof CachedAnalysisSchema>;

/** 7 days in Mongo; the per-instance memory copy lives for 1 hour. */
export const ANALYSIS_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MEMORY_CACHE_TTL_MS = 60 * 60 * 1000;

export type GetMixResult =
  | { status: 'ok'; state: MixState; views: number | null; storage: MixStorage }
  | { status: 'not-found'; detail: string }
  | { status: 'invalid'; detail: string }
  | { status: 'unavailable'; detail: string };

/**
 * Storage adapter. StatelessStore needs nothing; MongoStore is used when
 * MONGODB_URI is set and degrades to the stateless behaviour per call when
 * the database is unreachable.
 */
export interface Store {
  readonly kind: MixStorage;
  createMix(state: MixState): Promise<{ id: string; storage: MixStorage }>;
  getMix(id: string, opts?: { countView?: boolean }): Promise<GetMixResult>;
  getCachedAnalysis(key: string): Promise<CachedAnalysis | undefined>;
  setCachedAnalysis(key: string, value: CachedAnalysis): Promise<void>;
  /** Counts one request for `clientKey` (an already hashed IP). */
  hitRateLimit(policy: RateLimitPolicy, clientKey: string): Promise<RateLimitResult>;
}
