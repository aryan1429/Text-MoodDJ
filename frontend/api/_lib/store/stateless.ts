/**
 * StatelessStore: the keyless mode. Nothing is persisted.
 *  - Mixes: the id *is* the mix (codec.ts), so links work forever and on any
 *    deployment, but carry no view count.
 *  - Analysis cache: an in-memory LRU per warm function instance.
 *  - Rate limits: an in-memory sliding window per instance.
 * Both in-memory parts are best effort: Vercel runs several instances and
 * recycles them, so limits and cache hits are per instance.
 */
import { mixIdKind, type MixState } from '../../../shared/mix.js';
import { LruCache } from '../cache.js';
import { MixCodecError, decodeMixId, encodeMixId } from '../codec.js';
import { MemoryRateLimiter, type RateLimitPolicy, type RateLimitResult } from '../rateLimit.js';
import { CachedAnalysisSchema, MEMORY_CACHE_TTL_MS, type CachedAnalysis, type GetMixResult, type Store } from './types.js';

/** One memory cache and limiter per process, shared by both stores (Mongo uses them as L1 / fallback). */
export const memoryCache = new LruCache<CachedAnalysis>(500, MEMORY_CACHE_TTL_MS);
export const memoryLimiter = new MemoryRateLimiter();

export function decodeStatelessMix(id: string): GetMixResult {
  try {
    return { status: 'ok', state: decodeMixId(id), views: null, storage: 'stateless' };
  } catch (err) {
    return { status: 'invalid', detail: err instanceof MixCodecError ? err.message : 'The mix link is not valid.' };
  }
}

export class StatelessStore implements Store {
  readonly kind = 'stateless' as const;

  async createMix(state: MixState) {
    return { id: encodeMixId(state), storage: 'stateless' as const };
  }

  async getMix(id: string): Promise<GetMixResult> {
    const kind = mixIdKind(id);
    if (kind === 'stateless') return decodeStatelessMix(id);
    if (kind === 'stored') {
      return {
        status: 'not-found',
        detail: 'This mix was saved to a database that this deployment is not connected to.',
      };
    }
    return { status: 'invalid', detail: 'That is not a valid mix id.' };
  }

  async getCachedAnalysis(key: string) {
    const hit = memoryCache.get(key);
    if (!hit) return undefined;
    const parsed = CachedAnalysisSchema.safeParse(hit);
    return parsed.success ? parsed.data : undefined;
  }

  async setCachedAnalysis(key: string, value: CachedAnalysis) {
    memoryCache.set(key, value);
  }

  async hitRateLimit(policy: RateLimitPolicy, clientKey: string): Promise<RateLimitResult> {
    return memoryLimiter.hit(clientKey, policy);
  }
}
