import { createHash } from 'node:crypto';
import { canonicalText } from '../../shared/music.js';

/**
 * Cache key for an analysis: engine identity + SHA-256 of the canonical text.
 * Case is kept on purpose (caps change intensity); whitespace runs are not.
 * The raw text never appears in the key.
 */
export function analysisCacheKey(text: string, engineId: string): string {
  const digest = createHash('sha256').update(canonicalText(text), 'utf8').digest('base64url');
  return `analysis:${engineId}:${digest}`;
}

/** Small LRU with per-entry TTL, scoped to one warm function instance. */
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

  set(key: string, value: V): void {
    this.map.delete(key);
    this.map.set(key, { value, expires: this.now() + this.ttlMs });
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
