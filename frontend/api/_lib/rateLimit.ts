/**
 * In-memory token bucket per key (client IP). Best effort: each warm function
 * instance keeps its own buckets, which is enough to blunt bursts and keep the
 * Groq quota safe without a shared store.
 */
export type RateLimitResult = { ok: true; remaining: number } | { ok: false; retryAfterS: number };

export type RateLimiterOptions = {
  /** Bucket size (burst). */
  capacity: number;
  /** Tokens added per second. */
  refillPerSec: number;
  /** Max tracked keys; the least recently used are evicted beyond this. */
  maxKeys?: number;
  now?: () => number;
};

type Bucket = { tokens: number; updated: number };

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly capacity: number;
  private readonly refillPerMs: number;
  private readonly maxKeys: number;
  private readonly now: () => number;

  constructor(opts: RateLimiterOptions) {
    this.capacity = opts.capacity;
    this.refillPerMs = opts.refillPerSec / 1000;
    this.maxKeys = opts.maxKeys ?? 5000;
    this.now = opts.now ?? Date.now;
  }

  take(key: string, cost = 1): RateLimitResult {
    const t = this.now();
    const prev = this.buckets.get(key);
    let tokens = this.capacity;
    if (prev) {
      tokens = Math.min(this.capacity, prev.tokens + (t - prev.updated) * this.refillPerMs);
      this.buckets.delete(key); // re-insert below to keep LRU order
    }
    if (tokens >= cost) {
      this.buckets.set(key, { tokens: tokens - cost, updated: t });
      this.evict();
      return { ok: true, remaining: Math.floor(tokens - cost) };
    }
    this.buckets.set(key, { tokens, updated: t });
    this.evict();
    const retryAfterS = Math.max(1, Math.ceil((cost - tokens) / this.refillPerMs / 1000));
    return { ok: false, retryAfterS };
  }

  get size(): number {
    return this.buckets.size;
  }

  private evict() {
    while (this.buckets.size > this.maxKeys) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
    }
  }
}
