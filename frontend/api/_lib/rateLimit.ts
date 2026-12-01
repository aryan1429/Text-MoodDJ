/**
 * Rate limiting.
 *
 * Policies are per client IP (hashed before it is used as a key):
 *   analyze   20 analyses / minute
 *   mixCreate 30 shared mixes / hour
 *   track     40 track lookups / minute (the client polls while Render wakes)
 *   read      120 mix reads, mix pages and OG cards / minute (memory only)
 *
 * Two backends implement the same contract:
 *  - MemoryRateLimiter: sliding-window counter (the previous window's count,
 *    weighted by how much of it still overlaps, plus the current count). Per
 *    warm function instance, so it is best effort: it blunts bursts, but a
 *    client spread over several instances gets more.
 *  - Mongo (store/mongo.ts): a fixed window counter shared by every instance,
 *    using fixedWindow() below for the window maths.
 */
export type RateLimitPolicy = {
  name: 'analyze' | 'mixCreate' | 'track' | 'read';
  limit: number;
  windowMs: number;
  /** false: always use the in-memory limiter (cheap, read-heavy routes). */
  shared: boolean;
  /** Friendly, specific copy for the 429 body. */
  message: (retryAfterS: number) => string;
};

export const formatWait = (s: number): string => {
  if (s < 60) return `${s} s`;
  const m = Math.ceil(s / 60);
  return `${m} min`;
};

export const POLICIES = {
  analyze: {
    name: 'analyze',
    limit: 20,
    windowMs: 60_000,
    shared: true,
    message: (s) => `Easy on the decks: that's 20 analyses in a minute. Try again in ${formatWait(s)}.`,
  },
  mixCreate: {
    name: 'mixCreate',
    limit: 30,
    windowMs: 60 * 60_000,
    shared: true,
    message: (s) => `You've shared 30 mixes this hour. You can share again in ${formatWait(s)}.`,
  },
  track: {
    name: 'track',
    limit: 40,
    windowMs: 60_000,
    shared: false,
    message: (s) => `Too many track requests. Try again in ${formatWait(s)}.`,
  },
  read: {
    name: 'read',
    limit: 120,
    windowMs: 60_000,
    shared: false,
    message: (s) => `Too many requests. Try again in ${formatWait(s)}.`,
  },
} as const satisfies Record<string, RateLimitPolicy>;

export type RateLimitResult = {
  ok: boolean;
  limit: number;
  /** Requests left in the current window (0 when blocked). */
  remaining: number;
  /** Seconds until the window resets (fixed) or a slot frees up (sliding). */
  resetS: number;
  /** Seconds to wait before retrying; only meaningful when ok is false. */
  retryAfterS: number;
};

/** Window maths for a fixed-window counter: which window `now` is in and when it ends. */
export function fixedWindow(now: number, windowMs: number): { index: number; start: number; end: number } {
  const index = Math.floor(now / windowMs);
  return { index, start: index * windowMs, end: (index + 1) * windowMs };
}

/** Builds the result for a fixed-window count that already includes this request. */
export function fixedWindowResult(count: number, limit: number, now: number, windowMs: number): RateLimitResult {
  const { end } = fixedWindow(now, windowMs);
  const resetS = Math.max(1, Math.ceil((end - now) / 1000));
  const ok = count <= limit;
  return { ok, limit, remaining: Math.max(0, limit - count), resetS, retryAfterS: ok ? 0 : resetS };
}

type Entry = { window: number; count: number; prev: number };

export class MemoryRateLimiter {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly maxKeys = 10_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Counts one request for `key` under `policy`. Blocked requests are not counted. */
  hit(key: string, policy: Pick<RateLimitPolicy, 'limit' | 'windowMs' | 'name'>): RateLimitResult {
    const { limit, windowMs } = policy;
    const t = this.now();
    const { index, start, end } = fixedWindow(t, windowMs);
    const k = `${policy.name}:${key}`;
    let e = this.entries.get(k);
    if (e) this.entries.delete(k); // re-inserted below (LRU order)
    if (!e || e.window < index - 1) e = { window: index, count: 0, prev: 0 };
    else if (e.window === index - 1) e = { window: index, count: 0, prev: e.count };

    const elapsed = (t - start) / windowMs; // 0..1
    const weightedPrev = e.prev * (1 - elapsed);
    const estimate = weightedPrev + e.count;
    const ok = estimate + 1 <= limit + 1e-9;
    if (ok) e.count += 1;
    this.entries.set(k, e);
    this.evict();

    const used = Math.ceil(weightedPrev + e.count - 1e-9);
    const remaining = Math.max(0, limit - used);
    if (ok) {
      return { ok, limit, remaining, resetS: Math.max(1, Math.ceil((end - t) / 1000)), retryAfterS: 0 };
    }
    const retryAfterS = Math.max(1, Math.ceil(this.waitMs(e, t, start, end, limit, windowMs) / 1000));
    return { ok, limit, remaining: 0, resetS: retryAfterS, retryAfterS };
  }

  /** How long until prev*(1-f) + count + 1 <= limit. */
  private waitMs(e: Entry, t: number, start: number, end: number, limit: number, windowMs: number): number {
    if (e.count + 1 > limit) {
      // Not before this window ends; then the current count becomes the decaying previous one.
      const fNext = e.count > 0 ? Math.max(0, 1 - (limit - 1) / e.count) : 0;
      return end - t + fNext * windowMs;
    }
    const fNeeded = e.prev > 0 ? 1 - (limit - 1 - e.count) / e.prev : 0;
    return Math.max(0, start + fNeeded * windowMs - t);
  }

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }

  private evict() {
    while (this.entries.size > this.maxKeys) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
}

/** Standard rate-limit response headers (IETF RateLimit fields draft + Retry-After). */
export function rateLimitHeaders(r: RateLimitResult, policy: Pick<RateLimitPolicy, 'limit' | 'windowMs'>): Record<string, string> {
  const h: Record<string, string> = {
    'ratelimit-limit': String(r.limit),
    'ratelimit-remaining': String(r.remaining),
    'ratelimit-reset': String(r.resetS),
    'ratelimit-policy': `${policy.limit};w=${Math.round(policy.windowMs / 1000)}`,
  };
  if (!r.ok) h['retry-after'] = String(r.retryAfterS);
  return h;
}
