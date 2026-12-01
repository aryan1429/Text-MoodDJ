import { describe, expect, it } from 'vitest';
import { analysisCacheKey, LruCache } from '../api/_lib/cache';
import { RateLimiter } from '../api/_lib/rateLimit';
import { normalizeMood, parseMood } from '../shared/constants';
import { findKeywordRanges, segmentText } from '../shared/highlight';
import { fnv1a, keyFor, tempoFor, truncate } from '../shared/music';
import { AnalyzeMoodRequestSchema, AnalyzeMoodResponseSchema, MoodAnalysisSchema } from '../shared/schema';

describe('AnalyzeMoodRequestSchema', () => {
  it('trims and accepts 1..2000 chars', () => {
    expect(AnalyzeMoodRequestSchema.parse({ text: '  hi  ' })).toEqual({ text: 'hi' });
    expect(AnalyzeMoodRequestSchema.safeParse({ text: 'x'.repeat(2000) }).success).toBe(true);
  });
  it('rejects empty, whitespace, too long, wrong types', () => {
    for (const body of [{ text: '' }, { text: '   ' }, { text: 'x'.repeat(2001) }, { text: 5 }, {}, null, []]) {
      const r = AnalyzeMoodRequestSchema.safeParse(body);
      expect(r.success).toBe(false);
      if (!r.success) expect(r.error.issues[0].message.length).toBeGreaterThan(5);
    }
  });
});

describe('MoodAnalysisSchema', () => {
  const ok = {
    mood: 'joy',
    valence: 0.8,
    energy: 0.6,
    tempo_bpm: 120,
    key_scale: 'A minor',
    genre_tags: ['house'],
    synth_preset: 'neon-arp',
    reasoning_summary: 'x',
    signals: { keywords: [], negations: 0, intensity: 0 },
  };
  it('accepts a valid analysis', () => expect(MoodAnalysisSchema.safeParse(ok).success).toBe(true));
  it.each([
    ['mood', 'happy'],
    ['valence', 1.2],
    ['energy', -0.1],
    ['tempo_bpm', 200],
    ['tempo_bpm', 120.5],
    ['key_scale', 'H minor'],
    ['key_scale', 'A dorian'],
    ['genre_tags', []],
    ['genre_tags', ['a', 'b', 'c', 'd', 'e']],
    ['synth_preset', 'organ'],
    ['reasoning_summary', 'x'.repeat(201)],
  ])('rejects bad %s=%j', (field, value) => {
    expect(MoodAnalysisSchema.safeParse({ ...ok, [field]: value }).success).toBe(false);
  });
  it('response schema requires engine metadata and track fields', () => {
    expect(AnalyzeMoodResponseSchema.safeParse(ok).success).toBe(false);
    const full = {
      ...ok,
      engine: 'heuristic',
      latency_ms: 1,
      cached: false,
      track_status: 'pending',
      track: null,
      meme_url: null,
      legacy_emotion: null,
    };
    expect(AnalyzeMoodResponseSchema.safeParse(full).success).toBe(true);
    expect(AnalyzeMoodResponseSchema.safeParse({ ...full, engine: 'gpt' }).success).toBe(false);
  });
});

describe('mood labels', () => {
  it('parses aliases and rejects unknown labels', () => {
    expect(parseMood('Happy')).toBe('joy');
    expect(parseMood(' SADNESS ')).toBe('sadness');
    expect(parseMood('melancholic')).toBeNull();
    expect(normalizeMood('melancholic')).toBe('neutral');
    expect(normalizeMood(undefined)).toBe('neutral');
  });
});

describe('music helpers', () => {
  it('fnv1a is stable', () => {
    expect(fnv1a('')).toBe(0x811c9dc5);
    expect(fnv1a('hello')).toBe(fnv1a('hello'));
    expect(fnv1a('hello')).not.toBe(fnv1a('hellp'));
  });
  it('tempo stays in 60..180 and is an integer', () => {
    for (const e of [-1, 0, 0.5, 1, 2]) {
      const t = tempoFor('anger', e);
      expect(Number.isInteger(t)).toBe(true);
      expect(t).toBeGreaterThanOrEqual(60);
      expect(t).toBeLessThanOrEqual(180);
    }
  });
  it('key mode follows valence', () => {
    expect(keyFor(0.5, 0)).toBe('C major');
    expect(keyFor(0.49, 9)).toBe('A minor');
  });
  it('truncate respects the limit and marks the cut', () => {
    const t = truncate('word '.repeat(100), 50);
    expect(t.length).toBeLessThanOrEqual(50);
    expect(t.endsWith('…')).toBe(true);
    expect(truncate('short', 50)).toBe('short');
  });
});

describe('findKeywordRanges', () => {
  it('matches whole words case-insensitively', () => {
    const text = 'Sadly, I am SAD. Crusade? sad!';
    const r = findKeywordRanges(text, ['sad']);
    expect(r.map((x) => text.slice(x.start, x.end))).toEqual(['SAD', 'sad']);
  });
  it('matches phrases and emoji, preferring the longest overlap', () => {
    const text = 'not happy 😭 at all, happy?';
    const r = findKeywordRanges(text, ['happy', 'not happy', '😭']);
    expect(r.map((x) => text.slice(x.start, x.end))).toEqual(['not happy', '😭', 'happy']);
  });
  it('segments text for rendering without losing characters', () => {
    const text = 'I am fed up today';
    const segs = segmentText(text, findKeywordRanges(text, ['fed up']));
    expect(segs).toEqual([
      { text: 'I am ', hit: false },
      { text: 'fed up', hit: true },
      { text: ' today', hit: false },
    ]);
    expect(segs.map((s) => s.text).join('')).toBe(text);
  });
  it('ignores empty keywords and returns nothing for no hits', () => {
    expect(findKeywordRanges('hello', ['', '  ', 'bye'])).toEqual([]);
  });
});

describe('RateLimiter', () => {
  it('allows a burst, then blocks with a retry-after, then refills', () => {
    let now = 0;
    const rl = new RateLimiter({ capacity: 3, refillPerSec: 1, now: () => now });
    expect(rl.take('a').ok).toBe(true);
    expect(rl.take('a').ok).toBe(true);
    expect(rl.take('a').ok).toBe(true);
    const blocked = rl.take('a');
    expect(blocked).toEqual({ ok: false, retryAfterS: 1 });
    expect(rl.take('b').ok).toBe(true); // separate key
    now += 1000;
    expect(rl.take('a').ok).toBe(true);
    expect(rl.take('a').ok).toBe(false);
  });
  it('never exceeds capacity after a long idle period', () => {
    let now = 0;
    const rl = new RateLimiter({ capacity: 2, refillPerSec: 10, now: () => now });
    now += 60_000;
    expect(rl.take('k').ok).toBe(true);
    expect(rl.take('k').ok).toBe(true);
    expect(rl.take('k').ok).toBe(false);
  });
  it('evicts least recently used keys beyond maxKeys', () => {
    const rl = new RateLimiter({ capacity: 1, refillPerSec: 0.001, maxKeys: 2 });
    rl.take('a');
    rl.take('b');
    rl.take('c');
    expect(rl.size).toBe(2);
    expect(rl.take('a').ok).toBe(true); // "a" was evicted, so it starts with a full bucket
  });
});

describe('analysis cache', () => {
  it('keys on engine + canonical text, never the raw text', () => {
    const k1 = analysisCacheKey('I am  happy\n', 'heuristic:lex-1');
    const k2 = analysisCacheKey('I am happy', 'heuristic:lex-1');
    expect(k1).toBe(k2);
    expect(k1).not.toContain('happy');
    expect(analysisCacheKey('I am happy', 'llm:m')).not.toBe(k2);
    expect(analysisCacheKey('I AM HAPPY', 'heuristic:lex-1')).not.toBe(k2); // caps change intensity
  });
  it('LRU evicts the oldest entry and honours TTL', () => {
    let now = 0;
    const c = new LruCache<number>(2, 1000, () => now);
    c.set('a', 1);
    c.set('b', 2);
    expect(c.get('a')).toBe(1); // refresh a
    c.set('c', 3); // evicts b
    expect(c.get('b')).toBeUndefined();
    expect(c.get('a')).toBe(1);
    now += 1000;
    expect(c.get('a')).toBeUndefined();
    expect(c.size).toBe(1);
  });
});
