import { deflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as analyzePOST } from '../api/analyze-mood';
import { handleMixPage, localDevHost } from '../api/mix';
import { GET as getMix, POST as postMixNotAllowed } from '../api/mixes/[id]';
import { POST as createMix } from '../api/mixes/index';
import { analysisCacheKey, hashKey } from '../api/_lib/cache';
import { MAX_INFLATED_BYTES, MixCodecError, decodeMixId, encodeMixId } from '../api/_lib/codec';
import { newMixId } from '../api/_lib/ids';
import { publicOrigin, routeParam } from '../api/_lib/middleware';
import { escapeHtml, jsonForScript, mixMeta, renderMixErrorHtml, renderMixHtml } from '../api/_lib/mixPage';
import { MemoryRateLimiter, POLICIES, fixedWindowResult, formatWait, rateLimitHeaders } from '../api/_lib/rateLimit';
import { resetStoreForTests } from '../api/_lib/store';
import { MongoStore } from '../api/_lib/store/mongo';
import { HEURISTIC_VERSION } from '../shared/constants';
import { analyzeHeuristic } from '../shared/heuristics';
import {
  CreateMixRequestSchema,
  GetMixResponseSchema,
  MixStateSchema,
  STORED_MIX_ID_RE,
  expandMixTrack,
  fromCompactMix,
  mixIdKind,
  mixStateFromRequest,
  normalizeMixState,
  toCompactMix,
  type MixState,
} from '../shared/mix';
import { createSseParser, formatSse, parseStreamEvent, type RawSseEvent } from '../shared/stream';

/** Response.json() is typed unknown; tests inspect loosely. */
const j = async (r: Response): Promise<any> => r.json();

const TEMPLATE = `<!doctype html>
<html lang="en" data-mood="idle">
  <head>
    <meta charset="UTF-8" />
    <title>Text Mood DJ: turn your mood into music</title>
    <meta name="description" content="generic" />
    <meta name="theme-color" content="#0B0D12" />
    <meta property="og:title" content="generic" />
    <meta property="og:image" content="https://text-mood-dj.vercel.app/og.png" />
    <meta name="twitter:card" content="summary_large_image" />
  </head>
  <body><div id="root"></div></body>
</html>`;

function sampleMix(text = "Can't wait for the weekend, seeing my best friends!!", extra: Partial<MixState> = {}): MixState {
  const analysis = analyzeHeuristic(text).analysis;
  return normalizeMixState({
    v: 1,
    text,
    analysis: { ...analysis, engine: 'heuristic' },
    controls: { bpm: analysis.tempo_bpm + 2, drive: 0.61, tone: 0.72 },
    track: { track_name: 'Good Days', artist: 'Someone', video_id: 'abcdefghijk' },
    created_at: '2026-12-02T10:11:12.345Z',
    ...extra,
  });
}

const req = (url: string, init: RequestInit & { ip?: string } = {}) =>
  new Request(url, {
    ...init,
    headers: { 'x-forwarded-for': init.ip ?? `10.1.0.${Math.floor(Math.random() * 250)}`, ...(init.headers as Record<string, string>) },
  });

beforeEach(() => {
  resetStoreForTests();
  vi.stubEnv('GROQ_API_KEY', '');
  vi.stubEnv('MONGODB_URI', '');
});
afterEach(() => {
  vi.useRealTimers();
  resetStoreForTests();
});

/* ------------------------------------------------------------------------ */

describe('mix schema', () => {
  it('classifies ids by shape', () => {
    expect(mixIdKind('aB3_-x9Z')).toBe('stored');
    expect(mixIdKind(encodeMixId(sampleMix()))).toBe('stateless');
    expect(mixIdKind('short')).toBeNull();
    expect(mixIdKind('1abc')).toBeNull();
    expect(mixIdKind('2' + 'a'.repeat(40))).toBeNull(); // unknown codec version
    expect(mixIdKind('aB3_-x9Z/../')).toBeNull();
  });

  it('normalises floats and drops sub-second time', () => {
    const m = sampleMix();
    expect(m.created_at).toBe('2026-12-02T10:11:12.000Z');
    const odd = normalizeMixState({ ...m, controls: { bpm: 120, drive: 0.123456, tone: 0.999 } });
    expect(odd.controls).toEqual({ bpm: 120, drive: 0.12, tone: 1 });
  });

  it('create request: trims text, nulls empty text, strips unknown analysis fields', () => {
    const a = analyzeHeuristic('so happy').analysis;
    const parsed = CreateMixRequestSchema.parse({
      text: '   ',
      analysis: { ...a, engine: 'heuristic', latency_ms: 3, cached: false, track: null, secret: 'x' },
    });
    expect(parsed.text).toBeNull();
    expect(parsed.track).toBeNull();
    expect(parsed.controls).toBeNull();
    expect(parsed.analysis).not.toHaveProperty('secret');
    expect(parsed.analysis).not.toHaveProperty('latency_ms');
  });

  it('rejects tracks with unsafe or malformed ids and out-of-range controls', () => {
    const a = { ...analyzeHeuristic('so happy').analysis, engine: 'heuristic' };
    expect(CreateMixRequestSchema.safeParse({ analysis: a, track: { track_name: 'x', artist: 'y', video_id: 'javascript:' } }).success).toBe(false);
    expect(CreateMixRequestSchema.safeParse({ analysis: a, controls: { bpm: 500, drive: 0.5, tone: 0.5 } }).success).toBe(false);
    expect(CreateMixRequestSchema.safeParse({ analysis: { ...a, mood: 'ecstasy' } }).success).toBe(false);
    expect(CreateMixRequestSchema.safeParse({ analysis: a, text: 'x'.repeat(2001) }).success).toBe(false);
  });

  it('rebuilds every track URL from the video id', () => {
    const t = expandMixTrack({ track_name: 'A', artist: 'B', video_id: 'abcdefghijk' });
    expect(t.embed_url).toBe('https://www.youtube.com/embed/abcdefghijk');
    expect(t.thumbnail).toBe('https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg');
    const search = expandMixTrack({ track_name: 'Song & co', artist: 'Band', video_id: null });
    expect(search.embed_url).toBeNull();
    expect(search.youtube_url).toBe('https://www.youtube.com/results?search_query=Song%20%26%20co%20Band');
  });
});

describe('stateless mix codec', () => {
  it('round-trips a mix exactly (compact tuple and full id)', () => {
    const m = sampleMix();
    expect(fromCompactMix(toCompactMix(m))).toEqual(m);
    const id = encodeMixId(m);
    expect(id).toMatch(/^1[A-Za-z0-9_-]+$/);
    expect(decodeMixId(id)).toEqual(m);
  });

  it('round-trips null text / track / controls and an LLM model', () => {
    const m = sampleMix('meh', { text: null, track: null, controls: null });
    const llm = { ...m, analysis: { ...m.analysis, engine: 'groq-llm' as const, model: 'openai/gpt-oss-120b' } };
    expect(decodeMixId(encodeMixId(m))).toEqual(m);
    expect(decodeMixId(encodeMixId(llm))).toEqual(llm);
  });

  it('keeps a full 2,000-character text under the id length cap', () => {
    const text = Array.from({ length: 400 }, (_, i) => `w${(i * 7919) % 1000}`).join(' ').slice(0, 2000);
    const id = encodeMixId(sampleMix(text));
    expect(id.length).toBeLessThan(6000);
    expect(decodeMixId(id).text).toBe(text);
  });

  it('is deterministic (same mix, same id)', () => {
    expect(encodeMixId(sampleMix())).toBe(encodeMixId(sampleMix()));
  });

  it('rejects tampered, truncated, oversized and schema-invalid ids', () => {
    const id = encodeMixId(sampleMix());
    expect(() => decodeMixId(id.slice(0, 30))).toThrow(MixCodecError);
    expect(() => decodeMixId(`${id.slice(0, 20)}${id[20] === 'A' ? 'B' : 'A'}${id.slice(21)}`)).toThrow(MixCodecError);
    expect(() => decodeMixId('not-an-id')).toThrow(MixCodecError);
    const bomb = '1' + deflateRawSync(Buffer.alloc(MAX_INFLATED_BYTES * 4, 32)).toString('base64url');
    expect(() => decodeMixId(bomb)).toThrow(MixCodecError);
    const wrong = '1' + deflateRawSync(Buffer.from(JSON.stringify(['x'.repeat(30), 99, 'padding padding padding']))).toString('base64url');
    expect(() => decodeMixId(wrong)).toThrow(/valid mix/);
    const notJson = '1' + deflateRawSync(Buffer.from('{'.repeat(80) + 'not json at all, definitely')).toString('base64url');
    expect(() => decodeMixId(notJson)).toThrow(/not JSON/);
  });
});

describe('ids, cache keys and hashing', () => {
  it('newMixId is 8 URL-safe characters and effectively unique', () => {
    const ids = new Set(Array.from({ length: 2000 }, () => newMixId()));
    expect(ids.size).toBe(2000);
    for (const id of ids) expect(id).toMatch(STORED_MIX_ID_RE);
  });

  it('cache key = sha256 hex of engine version + canonical text', () => {
    const k = analysisCacheKey('I am  happy\n', `heuristic:${HEURISTIC_VERSION}`);
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(k).toBe(analysisCacheKey('I am happy', `heuristic:${HEURISTIC_VERSION}`));
    expect(k).not.toBe(analysisCacheKey('I am happy', 'heuristic:lex-0')); // version bump invalidates
    expect(k).not.toBe(analysisCacheKey('I am happy', 'llm:some-model'));
  });

  it('hashKey never exposes the raw value', () => {
    const h = hashKey('203.0.113.9');
    expect(h).not.toContain('203');
    expect(h).toHaveLength(22);
    expect(hashKey('203.0.113.9')).toBe(h);
  });
});

describe('rate limiting', () => {
  const policy = { name: 'analyze' as const, limit: 3, windowMs: 60_000 };

  it('sliding window: allows the limit, blocks with Retry-After, separates keys', () => {
    let now = 120_000; // window start
    const rl = new MemoryRateLimiter(100, () => now);
    expect(rl.hit('a', policy)).toMatchObject({ ok: true, remaining: 2 });
    expect(rl.hit('a', policy).ok).toBe(true);
    expect(rl.hit('a', policy)).toMatchObject({ ok: true, remaining: 0 });
    const blocked = rl.hit('a', policy);
    expect(blocked.ok).toBe(false);
    // Full window at t=0 of it: wait to the end, then until 3*(1-f) + 1 <= 3 -> f >= 1/3.
    expect(blocked.retryAfterS).toBe(80);
    expect(rl.hit('b', policy).ok).toBe(true);
    now += 80_000;
    expect(rl.hit('a', policy).ok).toBe(true);
  });

  it('the previous window decays instead of resetting at the boundary', () => {
    let now = 0;
    const rl = new MemoryRateLimiter(100, () => now);
    for (let i = 0; i < 3; i++) rl.hit('k', policy);
    now = 60_000; // next window starts: previous count still weighs 100 %
    expect(rl.hit('k', policy).ok).toBe(false);
    now = 60_000 + 30_000; // half way: 3 * 0.5 = 1.5 -> room for one
    expect(rl.hit('k', policy).ok).toBe(true);
    expect(rl.hit('k', policy).ok).toBe(false);
    now = 240_000; // long idle: fresh
    expect(rl.hit('k', policy).remaining).toBe(2);
  });

  it('evicts the least recently used keys', () => {
    const rl = new MemoryRateLimiter(2);
    rl.hit('a', policy);
    rl.hit('b', policy);
    rl.hit('c', policy);
    expect(rl.size).toBe(2);
  });

  it('fixed window (Mongo) maths and headers', () => {
    const ok = fixedWindowResult(20, 20, 30_000, 60_000);
    expect(ok).toMatchObject({ ok: true, remaining: 0, resetS: 30 });
    const blocked = fixedWindowResult(21, 20, 59_500, 60_000);
    expect(blocked).toMatchObject({ ok: false, retryAfterS: 1 });
    const h = rateLimitHeaders(blocked, POLICIES.analyze);
    expect(h).toMatchObject({ 'retry-after': '1', 'ratelimit-limit': '20', 'ratelimit-policy': '20;w=60' });
    expect(rateLimitHeaders(ok, POLICIES.analyze)['retry-after']).toBeUndefined();
  });

  it('friendly messages name the limit and the wait', () => {
    expect(formatWait(42)).toBe('42 s');
    expect(formatWait(61)).toBe('2 min');
    expect(POLICIES.analyze.message(12)).toMatch(/20 analyses in a minute.*12 s/);
    expect(POLICIES.mixCreate.message(600)).toMatch(/30 mixes this hour.*10 min/);
  });
});

describe('SSE helpers', () => {
  it('parses frames split across arbitrary chunks, CRLF, comments and multi-line data', () => {
    const events: RawSseEvent[] = [];
    const p = createSseParser((e) => events.push(e));
    const stream = `: keep-alive\r\nevent: received\r\ndata: {"chars":5}\r\n\r\nevent: x\ndata: a\ndata: b\n\ndata: plain\r`;
    for (const ch of stream) p.feed(ch);
    p.feed('\n\n');
    p.end();
    expect(events).toEqual([
      { event: 'received', data: '{"chars":5}' },
      { event: 'x', data: 'a\nb' },
      { event: 'message', data: 'plain' },
    ]);
  });

  it('formatSse round-trips through the parser and the event schemas', () => {
    const events: RawSseEvent[] = [];
    const p = createSseParser((e) => events.push(e));
    p.feed(formatSse('analyzing', { engine: 'heuristic' }) + formatSse('received', { chars: -1 }));
    expect(parseStreamEvent(events[0])).toEqual({ event: 'analyzing', data: { engine: 'heuristic' } });
    expect(parseStreamEvent(events[1])).toBeNull(); // fails its schema
    expect(parseStreamEvent({ event: 'nope', data: '{}' })).toBeNull();
    expect(parseStreamEvent({ event: 'received', data: 'not json' })).toBeNull();
  });
});

describe('mix page HTML', () => {
  it('escapes every interpolated value and replaces the generic tags', () => {
    const evil = sampleMix(`</script><script>alert(1)</script> "quoted" & 'single' $& $1`);
    const html = renderMixHtml(TEMPLATE, { id: 'aB3_-x9Z', mix: evil, views: 3, storage: 'mongo' }, 'https://tmd.example');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html.match(/property="og:title"/g)).toHaveLength(1);
    expect(html).not.toContain('content="generic"');
    expect(html).toContain('<meta property="og:image" content="https://tmd.example/api/og?id=aB3_-x9Z" />');
    expect(html).toContain('<meta property="og:url" content="https://tmd.example/mix/aB3_-x9Z" />');
    expect(html).toContain(`<html data-mood="${evil.analysis.mood}" lang="en">`);
    expect(html).toContain('&quot;quoted&quot; &amp; &#39;single&#39; $&amp; $1');
    // The inert JSON parses back to the same mix.
    const json = /<script type="application\/json" id="tmd-mix">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
    expect(json).not.toContain('</');
    expect(JSON.parse(json).mix).toEqual(evil);
  });

  it('escapeHtml / jsonForScript neutralise markup and line separators', () => {
    expect(escapeHtml(`<a href="x">'&\``)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#96;');
    const s = jsonForScript({ t: `</script><!-- ${String.fromCharCode(0x2028)}` });
    expect(s).not.toMatch(/[<>]/);
    expect(s).not.toContain(String.fromCharCode(0x2028));
    expect(JSON.parse(s)).toEqual({ t: `</script><!-- ${String.fromCharCode(0x2028)}` });
  });
});

describe('middleware helpers', () => {
  it('publicOrigin trusts only well-formed forwarded hosts', () => {
    const r = (h: Record<string, string>) => new Request('http://internal:3000/x', { headers: h });
    expect(publicOrigin(r({ 'x-forwarded-host': 'tmd.vercel.app', 'x-forwarded-proto': 'https' }))).toBe('https://tmd.vercel.app');
    expect(publicOrigin(r({ 'x-forwarded-host': 'evil"><script>', 'x-forwarded-proto': 'https' }))).toBe('http://internal:3000');
    expect(publicOrigin(r({ host: 'localhost:5173' }))).toBe('http://localhost:5173');
  });

  it('routeParam reads the query first, then the last path segment', () => {
    expect(routeParam(new Request('http://x/api/mixes/abc?id=zzz'))).toBe('zzz');
    expect(routeParam(new Request('http://x/api/mixes/abc/'))).toBe('abc');
    expect(routeParam(new Request('http://x/api/mixes/%E0%A4%A'))).toBe('');
  });
});

/* ------------------------------------------------------------------------ */

const createBody = (overrides: Record<string, unknown> = {}) => {
  const m = sampleMix();
  return JSON.stringify({ text: m.text, analysis: m.analysis, track: m.track, controls: m.controls, ...overrides });
};
const postMix = (body: string, ip?: string) =>
  createMix(req('http://localhost:5173/api/mixes', { method: 'POST', body, ip, headers: { 'content-type': 'application/json' } }));

describe('POST /api/mixes + GET /api/mixes/:id (stateless mode)', () => {
  it('creates a stateless mix and reads it back', async () => {
    const res = await postMix(createBody());
    expect(res.status).toBe(201);
    const created = await j(res);
    expect(created.storage).toBe('stateless');
    expect(created.url).toBe(`http://localhost:5173/mix/${created.id}`);
    expect(res.headers.get('ratelimit-limit')).toBe('30');

    const got = await getMix(req(`http://localhost/api/mixes/${created.id}`));
    expect(got.status).toBe(200);
    expect(got.headers.get('cache-control')).toContain('immutable');
    const body = GetMixResponseSchema.parse(await j(got));
    expect(body.views).toBeNull();
    expect(body.mix.text).toBe(sampleMix().text);
    expect(body.mix.controls).toEqual(sampleMix().controls);
  });

  it('400s bad bodies and ids, 404s stored ids without a database', async () => {
    expect((await postMix('{')).status).toBe(400);
    expect((await postMix(createBody({ analysis: { mood: 'joy' } }))).status).toBe(400);
    const tooBig = await postMix(JSON.stringify({ text: 'x'.repeat(40_000) }));
    expect(tooBig.status).toBe(413);
    expect((await getMix(req('http://localhost/api/mixes/!!'))).status).toBe(400);
    expect((await getMix(req(`http://localhost/api/mixes/1${'A'.repeat(40)}`))).status).toBe(400);
    const stored = await getMix(req('http://localhost/api/mixes/aB3_-x9Z'));
    expect(stored.status).toBe(404);
    expect((await j(stored)).detail).toMatch(/database/);
    expect(postMixNotAllowed().status).toBe(405);
  });

  it('rate limits mix creation (30/hour) with a friendly 429', async () => {
    let last: Response | null = null;
    for (let i = 0; i < 31; i++) last = await postMix(createBody(), '198.51.100.7');
    expect(last?.status).toBe(429);
    const body = await j(last!);
    expect(body.detail).toMatch(/30 mixes this hour/);
    expect(Number(last!.headers.get('retry-after'))).toBeGreaterThan(60);
  });
});

describe('/mix/:id page', () => {
  it('serves the app with per-mix tags for a valid id', async () => {
    const id = encodeMixId(sampleMix());
    const res = await handleMixPage(req(`http://localhost/api/mix?id=${id}`, { headers: { 'x-forwarded-host': 'tmd.example', 'x-forwarded-proto': 'https' } }), TEMPLATE);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain(`https://tmd.example/api/og?id=${id}`);
    expect(html).toMatch(/<title>Joy mix: “Can&#39;t wait/);
  });

  it('still serves the app shell (with a status) for unknown or bad ids', async () => {
    const missing = await handleMixPage(req('http://localhost/api/mix?id=aB3_-x9Z'), TEMPLATE);
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain('content="generic"');
    expect((await handleMixPage(req('http://localhost/api/mix?id=%3Cx%3E'), TEMPLATE)).status).toBe(400);
  });

  it('embeds the reason a mix cannot be shown, escaped, so the SPA does not ask again', async () => {
    const res = await handleMixPage(req('http://localhost/api/mix?id=aB3_-x9Z'), TEMPLATE);
    const html = await res.text();
    const raw = /<script type="application\/json" id="tmd-mix-error">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
    expect(JSON.parse(raw)).toMatchObject({ id: 'aB3_-x9Z', status: 404 });
    expect(html).toContain('name="robots" content="noindex"');
    const evil = renderMixErrorHtml(TEMPLATE, 'x', 400, '</script><script>alert(1)</script>');
    expect(evil).not.toContain('<script>alert(1)');
  });

  it('does not repeat the artist when the legacy title already names it', () => {
    const mix = { ...sampleMix(), track: { track_name: 'Dancing Queen - ABBA', artist: 'ABBA', video_id: null } };
    expect(mixMeta(mix).description).toContain('Track: Dancing Queen - ABBA.');
    const other = { ...sampleMix(), track: { track_name: 'Dancing Queen', artist: 'ABBA', video_id: null } };
    expect(mixMeta(other).description).toContain('Track: Dancing Queen by ABBA.');
  });

  it('uses the live dev server template only under vercel dev (VERCEL_URL=localhost:PORT)', () => {
    expect(localDevHost({ VERCEL_URL: 'localhost:5174' })).toBe('localhost:5174');
    expect(localDevHost({ VERCEL_URL: '127.0.0.1:3000' })).toBe('127.0.0.1:3000');
    expect(localDevHost({ VERCEL_URL: 'text-mood-dj-abc.vercel.app' })).toBeNull();
    expect(localDevHost({ VERCEL_URL: 'localhost.evil.com' })).toBeNull();
    expect(localDevHost({})).toBeNull();
  });

  it('redirects to /?mix= when the template cannot be loaded', async () => {
    const res = await handleMixPage(req('http://localhost/api/mix?id=aB3_-x9Z'), null);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/?mix=aB3_-x9Z');
  });
});

describe('POST /api/analyze-mood streaming + cache', () => {
  const legacyAsleep = () =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );

  async function readSse(res: Response) {
    const events: RawSseEvent[] = [];
    const p = createSseParser((e) => events.push(e));
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      p.feed(dec.decode(value, { stream: true }));
    }
    p.end();
    return events.map((e) => parseStreamEvent(e));
  }

  const analyzeReq = (text: string, accept = 'text/event-stream', ip = '192.0.2.10') =>
    req('http://localhost/api/analyze-mood', {
      method: 'POST',
      ip,
      headers: { 'content-type': 'application/json', accept },
      body: JSON.stringify({ text }),
    });

  it('streams the stages in order, then hits the cache next time', async () => {
    legacyAsleep();
    const first = await analyzePOST(analyzeReq('I am so happy today!!'));
    expect(first.headers.get('content-type')).toContain('text/event-stream');
    expect(first.headers.get('x-cache')).toBe('MISS');
    const ev1 = await readSse(first);
    expect(ev1.map((e) => e?.event)).toEqual(['received', 'analyzing', 'validated', 'track', 'done']);
    const done = ev1[4]!;
    expect(done.event === 'done' && done.data.track_status).toBe('pending');

    const second = await analyzePOST(analyzeReq('I am so  happy today!!'));
    expect(second.headers.get('x-cache')).toBe('HIT');
    const ev2 = await readSse(second);
    expect(ev2.map((e) => e?.event)).toEqual(['received', 'cache-hit', 'validated', 'track', 'done']);
    const done2 = ev2[4]!;
    expect(done2.event === 'done' && done2.data.cached).toBe(true);
  });

  it('JSON mode reports cached + X-Cache and RateLimit headers', async () => {
    legacyAsleep();
    const a = await analyzePOST(analyzeReq('calm and peaceful', 'application/json', '192.0.2.11'));
    const b = await analyzePOST(analyzeReq('calm and peaceful', 'application/json', '192.0.2.11'));
    expect(a.headers.get('x-cache')).toBe('MISS');
    expect(b.headers.get('x-cache')).toBe('HIT');
    expect((await j(a)).cached).toBe(false);
    expect((await j(b)).cached).toBe(true);
    expect(b.headers.get('ratelimit-remaining')).toBe('18');
  });

  it('rejects before streaming: 400 and 429 are plain JSON', async () => {
    legacyAsleep();
    const bad = await analyzePOST(analyzeReq('   '));
    expect(bad.status).toBe(400);
    expect(bad.headers.get('content-type')).toContain('application/json');
    let last: Response | null = null;
    for (let i = 0; i < 21; i++) last = await analyzePOST(analyzeReq(`msg ${i}`, 'application/json', '192.0.2.99'));
    expect(last?.status).toBe(429);
    expect((await j(last!)).detail).toMatch(/20 analyses in a minute/);
  });
});

/* ------------------------------------------------------------------------ */

/** Just enough of the driver's Collection API for MongoStore (in-memory, single process). */
function fakeDb(opts: { failConnect?: boolean } = {}) {
  const cols = new Map<string, Map<string, Record<string, unknown>>>();
  const calls: string[] = [];
  const col = (name: string) => {
    if (!cols.has(name)) cols.set(name, new Map());
    const docs = cols.get(name)!;
    return {
      createIndex: async () => 'ok',
      insertOne: async (doc: Record<string, unknown>) => {
        calls.push(`${name}.insertOne`);
        if (docs.has(doc._id as string)) throw Object.assign(new Error('dup'), { code: 11000 });
        docs.set(doc._id as string, structuredClone(doc));
        return { acknowledged: true };
      },
      findOne: async (q: { _id: string; expiresAt?: { $gt: Date } }) => {
        const d = docs.get(q._id);
        if (!d) return null;
        if (q.expiresAt && !((d.expiresAt as Date) > q.expiresAt.$gt)) return null;
        return structuredClone(d);
      },
      findOneAndUpdate: async (q: { _id: string }, u: { $inc?: Record<string, number>; $setOnInsert?: Record<string, unknown> }, o: { upsert?: boolean }) => {
        calls.push(`${name}.findOneAndUpdate`);
        let d = docs.get(q._id);
        if (!d) {
          if (!o.upsert) return null;
          d = { _id: q._id, ...(u.$setOnInsert ?? {}) };
          docs.set(q._id, d);
        }
        for (const [k, v] of Object.entries(u.$inc ?? {})) d[k] = ((d[k] as number) ?? 0) + v;
        return structuredClone(d);
      },
      updateOne: async (q: { _id: string }, u: { $set: Record<string, unknown> }) => {
        calls.push(`${name}.updateOne`);
        docs.set(q._id, { ...(docs.get(q._id) ?? { _id: q._id }), ...u.$set });
        return { acknowledged: true };
      },
    };
  };
  const db = { collection: col };
  return {
    cols,
    calls,
    getDb: async () => {
      if (opts.failConnect) throw new Error('ECONNREFUSED');
      return db as never;
    },
  };
}

describe('MongoStore (fake driver)', () => {
  it('stores mixes under short ids and counts views', async () => {
    const f = fakeDb();
    const store = new MongoStore(f.getDb);
    const { id, storage } = await store.createMix(sampleMix());
    expect(storage).toBe('mongo');
    expect(id).toMatch(STORED_MIX_ID_RE);
    const a = await store.getMix(id, { countView: true });
    const b = await store.getMix(id, { countView: true });
    expect(a.status === 'ok' && a.views).toBe(1);
    expect(b.status === 'ok' && b.views).toBe(2);
    expect(b.status === 'ok' && MixStateSchema.parse(b.state)).toEqual(sampleMix());
    expect((await store.getMix('zzzzzzzz')).status).toBe('not-found');
    // Stateless ids still decode without touching the database.
    const sid = encodeMixId(sampleMix());
    expect((await store.getMix(sid)).status).toBe('ok');
  });

  it('caches analyses with a 7-day expiry and serves them from memory first', async () => {
    let now = 1_000_000;
    const f = fakeDb();
    const store = new MongoStore(f.getDb, () => now);
    const value = { analysis: analyzeHeuristic('happy').analysis, engine: 'heuristic' as const };
    await store.setCachedAnalysis('k1', value);
    const doc = f.cols.get('cache')!.get('k1')!;
    expect((doc.expiresAt as Date).getTime()).toBe(now + 7 * 24 * 3600 * 1000);
    expect(await store.getCachedAnalysis('k1')).toEqual(value);
    resetStoreForTests(); // drop the memory L1: the next read comes from "Mongo"
    expect(await store.getCachedAnalysis('k1')).toEqual(value);
    now += 8 * 24 * 3600 * 1000;
    resetStoreForTests();
    expect(await store.getCachedAnalysis('k1')).toBeUndefined();
  });

  it('shared fixed-window rate limit; memory-only policies skip the database', async () => {
    const f = fakeDb();
    const store = new MongoStore(f.getDb, () => 5_000);
    const results = [];
    for (let i = 0; i < 21; i++) results.push(await store.hitRateLimit(POLICIES.analyze, 'ip1'));
    expect(results[19].ok).toBe(true);
    expect(results[20]).toMatchObject({ ok: false, retryAfterS: 55 });
    expect([...f.cols.get('ratelimits')!.keys()]).toEqual(['analyze:ip1:0']);
    await store.hitRateLimit(POLICIES.read, 'ip1');
    expect(f.calls.filter((c) => c.startsWith('ratelimits')).length).toBe(21);
  });

  it('degrades to stateless behaviour when the database is down (circuit breaker)', async () => {
    const f = fakeDb({ failConnect: true });
    const store = new MongoStore(f.getDb);
    const created = await store.createMix(sampleMix());
    expect(created.storage).toBe('stateless');
    expect(decodeMixId(created.id)).toEqual(sampleMix());
    expect((await store.getMix('aB3_-x9Z')).status).toBe('unavailable');
    expect((await store.hitRateLimit(POLICIES.analyze, 'ip')).ok).toBe(true);
    expect(await store.getCachedAnalysis('nope')).toBeUndefined();
  });

  it('POST /api/mixes uses Mongo ids when a store is configured', async () => {
    const f = fakeDb();
    resetStoreForTests(new MongoStore(f.getDb));
    const res = await postMix(createBody());
    const body = await j(res);
    expect(body.storage).toBe('mongo');
    expect(body.id).toMatch(STORED_MIX_ID_RE);
    const got = await getMix(req(`http://localhost/api/mixes/${body.id}`));
    expect(got.headers.get('cache-control')).toBe('no-store');
    expect((await j(got)).views).toBe(1);
  });
});

describe('mixStateFromRequest', () => {
  it('stamps the time and validates the result', () => {
    const m = sampleMix();
    const s = mixStateFromRequest(CreateMixRequestSchema.parse({ text: m.text, analysis: m.analysis }), new Date('2026-01-01T00:00:00.999Z'));
    expect(s.created_at).toBe('2026-01-01T00:00:00.000Z');
    expect(s.track).toBeNull();
    expect(MixStateSchema.safeParse(s).success).toBe(true);
  });
});
