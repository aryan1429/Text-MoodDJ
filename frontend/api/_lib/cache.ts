import { createHash } from 'node:crypto';
import { canonicalText } from '../../shared/music.js';

/**
 * Cache key for an analysis: SHA-256 (hex) of the engine identity (engine +
 * lexicon version, or LLM model) and the canonical text. Case is kept on
 * purpose (caps change intensity); whitespace runs are not. The raw text
 * never appears in the key, so the key is used as a Mongo `_id` as is.
 */
export function analysisCacheKey(text: string, engineId: string): string {
  return createHash('sha256').update(`${engineId}\u0000${canonicalText(text)}`, 'utf8').digest('hex');
}

/** Hashes a client IP for rate-limit keys so raw addresses are never stored. */
export function hashKey(value: string, salt = 'tmd-rl-v1'): string {
  return createHash('sha256').update(`${salt}\u0000${value}`, 'utf8').digest('base64url').slice(0, 22);
}

/** Small LRU with per-entry TTL (optional per-entry override), scoped to one warm function instance. */
export class LruCache<V> {
  private readonly map = new Map<string, { value: V; expires: number }>();

  constructor(
    private readonly maxEntries = 500,
    private readonly ttlMs = 60 * 60 * 1000,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): V | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (hit.expires <= this.now()) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, hit);
    return hit.value;
  }

  set(key: string, value: V, ttlMs = this.ttlMs): void {
    this.map.delete(key);
    this.map.set(key, { value, expires: this.now() + ttlMs });
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}
