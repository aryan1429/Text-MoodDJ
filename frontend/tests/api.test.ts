import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as analyzePOST, GET as analyzeGET } from '../api/analyze-mood';
import { GET as healthGET } from '../api/health';
import { GET as trackGET } from '../api/track';
import { clearAnalysisCache } from '../api/_lib/engine';
import { analyzeWithGroq, extractJson, repairLlmOutput, requestBody } from '../api/_lib/groq';
import { resetLegacySession, sanitizeTrack } from '../api/_lib/legacy';
import { LEGACY_SEED_TEXT } from '../shared/constants';
import { analyzeHeuristic } from '../shared/heuristics';
import { AnalyzeMoodResponseSchema, HealthResponseSchema, TrackResponseSchema } from '../shared/schema';

/** Response.json() is typed unknown; tests inspect loosely. */
const j = async (r: Response | Promise<Response>): Promise<any> => (await r).json();

type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;

const TRACK = {
  track_name: 'Fun &amp; Energetic',
  artist: 'Chan',
  youtube_url: 'https://www.youtube.com/watch?v=abcdefghijk',
  youtube_music_url: 'javascript:alert(1)',
  embed_url: 'https://www.youtube.com/embed/abcdefghijk',
  thumbnail: 'https://i.ytimg.com/x.jpg',
  video_id: 'abcdefghijk',
  description: 'dropped',
};

function stubFetch(route: Route) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push({ url, init });
      return route(url, init);
    }),
  );
  return calls;
}

const legacyOk: Route = (url, init) => {
  if (url.endsWith('/api/session')) return Response.json({ session_id: 'srv-1' });
  if (url.endsWith('/api/analyze')) {
    const { text } = JSON.parse(String(init?.body));
    return Response.json({ session_id: 'srv-1', emotion: text.includes('furious') ? 'anger' : 'joy', confidence: 0.9, track: TRACK, meme_url: 'https://giphy.com/x.gif' });
  }
  return new Response('nope', { status: 404 });
};

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('http://localhost/api/analyze-mood', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.0.0.${Math.floor(Math.random() * 250)}`, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

beforeEach(() => {
  clearAnalysisCache();
  resetLegacySession();
  vi.stubEnv('GROQ_API_KEY', '');
  vi.stubEnv('MONGODB_URI', '');
});
afterEach(() => vi.useRealTimers());

describe('POST /api/analyze-mood (keyless heuristic mode)', () => {
  it('returns a schema-valid analysis with the track attached', async () => {
    const calls = stubFetch(legacyOk);
    const res = await analyzePOST(post({ text: 'The printer jammed again and I am furious' }));
    expect(res.status).toBe(200);
    const body = AnalyzeMoodResponseSchema.parse(await res.json());
    expect(body).toMatchObject({ mood: 'anger', engine: 'heuristic', cached: false, track_status: 'ready', legacy_emotion: 'anger' });
    expect(body.model).toBeUndefined();
    expect(body.track?.youtube_music_url).toBeNull(); // non-http URL dropped
    expect(body.signals.keywords).toContain('furious');
    // The user's text is never sent to the legacy server: only the mood's seed text.
    const analyzeCall = calls.find((c) => c.url.endsWith('/api/analyze'));
    expect(JSON.parse(String(analyzeCall?.init?.body)).text).toBe(LEGACY_SEED_TEXT.anger);
    const headers = new Headers(analyzeCall?.init?.headers);
    expect(headers.get('x-session-id')).toBe('srv-1');
  });

  it('marks repeat requests as cached and stays deterministic', async () => {
    stubFetch(legacyOk);
    const a = await j(analyzePOST(post({ text: 'so happy today' })));
    const b = await j(analyzePOST(post({ text: '  so happy   today ' })));
    expect(a.cached).toBe(false);
    expect(b.cached).toBe(true);
    const strip = ({ cached: _c, latency_ms: _l, track: _t, meme_url: _m, ...rest }: Record<string, unknown>) => rest;
    expect(strip(b)).toEqual(strip(a));
  });

  it('answers without a track (pending) when the legacy server is slow', async () => {
    stubFetch((url, init) =>
      new Promise<Response>((resolve, reject) => {
        const t = setTimeout(() => resolve(legacyOk(url, init) as Response), 30_000);
        init?.signal?.addEventListener('abort', () => {
          clearTimeout(t);
          reject(new DOMException('aborted', 'AbortError'));
        });
      }),
    );
    const started = Date.now();
    const res = await analyzePOST(post({ text: 'I feel calm' }));
    const body = await j(res);
    expect(Date.now() - started).toBeLessThan(4000);
    expect(body).toMatchObject({ track_status: 'pending', track: null, meme_url: null, legacy_emotion: null });
  });

  it('answers pending when the legacy server errors', async () => {
    stubFetch(() => new Response('boom', { status: 502 }));
    const body = await j(analyzePOST(post({ text: 'hello there' })));
    expect(body.track_status).toBe('pending');
  });

  it('validates input', async () => {
    stubFetch(legacyOk);
    const cases: [unknown, number][] = [
      [{ text: '' }, 400],
      [{ text: 'x'.repeat(2001) }, 400],
      [{ nope: 1 }, 400],
      ['not json', 400],
    ];
    for (const [body, status] of cases) {
      const res = await analyzePOST(post(body));
      expect(res.status).toBe(status);
      expect(typeof (await j(res)).detail).toBe('string');
    }
    const wrongType = await analyzePOST(post({ text: 'hi' }, { 'content-type': 'text/plain' }));
    expect(wrongType.status).toBe(415);
    expect(analyzeGET().status).toBe(405);
  });

  it('rate limits bursts per IP with Retry-After', async () => {
    stubFetch(legacyOk);
    let last: Response | null = null;
    for (let i = 0; i < 21; i++) last = await analyzePOST(post({ text: `msg ${i}` }, { 'x-forwarded-for': '203.0.113.9' }));
    expect(last?.status).toBe(429);
    expect(Number(last?.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
  });
});

describe('LLM path (GROQ_API_KEY set)', () => {
  const completion = (content: string) => Response.json({ choices: [{ message: { content } }] });
  const llmJson = {
    mood: 'Sad',
    valence: 1.7,
    energy: '0.2',
    tempo_bpm: 999,
    key_scale: 'f# min',
    genre_tags: ['Ambient', 'ambient', 'Piano'],
    synth_preset: 'organ',
    reasoning_summary: 'Mentions missing someone.',
    keywords: ['missing someone', 'invented word'],
  };

  it('uses the model, repairs fields and keeps only real keywords', async () => {
    vi.stubEnv('GROQ_API_KEY', 'test-key');
    const calls = stubFetch((url, init) => {
      if (url.includes('groq.com')) return completion('```json\n' + JSON.stringify(llmJson) + '\n```');
      return legacyOk(url, init);
    });
    const res = await analyzePOST(post({ text: 'Rainy night, missing someone' }));
    const body = AnalyzeMoodResponseSchema.parse(await res.json());
    expect(body).toMatchObject({
      engine: 'groq-llm',
      model: 'openai/gpt-oss-120b',
      mood: 'sadness',
      valence: 1,
      energy: 0.2,
      tempo_bpm: 180,
      key_scale: 'F# minor',
      genre_tags: ['ambient', 'piano'],
      synth_preset: 'rain-keys',
    });
    expect(body.signals.keywords).toEqual(['missing someone']);
    const groqCall = calls.find((c) => c.url.includes('groq.com'));
    const sent = JSON.parse(String(groqCall?.init?.body));
    expect(sent).toMatchObject({ reasoning_effort: 'low', include_reasoning: false, response_format: { type: 'json_object' } });
    expect(new Headers(groqCall?.init?.headers).get('authorization')).toBe('Bearer test-key');
  });

  it('retries once on the fallback model, then falls back to heuristics', async () => {
    vi.stubEnv('GROQ_API_KEY', 'test-key');
    const models: string[] = [];
    stubFetch((url, init) => {
      if (url.includes('groq.com')) {
        models.push(JSON.parse(String(init?.body)).model);
        return new Response('{"error":"down"}', { status: 503 });
      }
      return legacyOk(url, init);
    });
    const body = await j(analyzePOST(post({ text: 'I am so happy' })));
    expect(models).toEqual(['openai/gpt-oss-120b', 'qwen/qwen3.8-27b']);
    expect(body.engine).toBe('heuristic');
    expect(body.mood).toBe('joy');
  });

  it('succeeds on the retry when the first answer is invalid', async () => {
    let n = 0;
    stubFetch(() => (++n === 1 ? completion('not json at all') : completion(JSON.stringify({ ...llmJson, mood: 'joy' }))));
    const h = analyzeHeuristic('so happy').analysis;
    const r = await analyzeWithGroq('so happy', h, { apiKey: 'k', model: 'openai/gpt-oss-120b', fallbackModel: 'qwen/qwen3.8-27b' });
    expect(r.model).toBe('qwen/qwen3.8-27b');
    expect(r.analysis.mood).toBe('joy');
  });

  it('builds model-specific request params', () => {
    expect(requestBody('qwen/qwen3.8-27b', 'x')).toMatchObject({ reasoning_format: 'hidden' });
    expect(requestBody('qwen/qwen3.8-27b', 'x')).not.toHaveProperty('reasoning_effort');
  });

  it('extractJson tolerates prose around the object and rejects garbage', () => {
    expect(extractJson('Sure! {"a":1} hope that helps')).toEqual({ a: 1 });
    expect(() => extractJson('nothing here')).toThrow();
  });

  it('repair rejects unknown moods so the caller can retry', () => {
    const h = analyzeHeuristic('x').analysis;
    expect(() => repairLlmOutput({ ...llmJson, mood: 'melancholic' }, 'x', h)).toThrow(/Unknown mood/);
  });
});

describe('GET /api/track', () => {
  it('returns a fresh track for a mood', async () => {
    stubFetch(legacyOk);
    const res = await trackGET(new Request('http://localhost/api/track?mood=anger'));
    expect(res.status).toBe(200);
    const body = TrackResponseSchema.parse(await res.json());
    expect(body).toMatchObject({ mood: 'anger', track_status: 'ready', legacy_emotion: 'anger' });
  });
  it('rejects unknown moods', async () => {
    stubFetch(legacyOk);
    expect((await trackGET(new Request('http://localhost/api/track?mood=meh'))).status).toBe(400);
  });
  it('asks the client to retry while the legacy server wakes', async () => {
    stubFetch(() => {
      throw new TypeError('fetch failed');
    });
    const res = await trackGET(new Request('http://localhost/api/track?mood=joy'));
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('3');
  });
});

describe('GET /api/health', () => {
  it('reports keyless mode without leaking secrets', async () => {
    const body = HealthResponseSchema.parse(await healthGET().json());
    expect(body).toMatchObject({ ok: true, engines: { llm: false, heuristic: true }, storage: 'stateless' });
  });
  it('reports configured engines', async () => {
    vi.stubEnv('GROQ_API_KEY', 'super-secret');
    vi.stubEnv('MONGODB_URI', 'mongodb+srv://user:pass@host');
    const raw = await healthGET().text();
    expect(raw).not.toContain('super-secret');
    expect(raw).not.toContain('mongodb');
    expect(JSON.parse(raw)).toMatchObject({ engines: { llm: true }, storage: 'mongo' });
  });
});

describe('sanitizeTrack', () => {
  it('drops unknown fields and unsafe URLs', () => {
    const t = sanitizeTrack({ ...TRACK, video_id: 'bad id', thumbnail: 'javascript:x' });
    expect(t).not.toHaveProperty('description');
    expect(t?.video_id).toBeNull();
    expect(t?.thumbnail).toBeNull();
    expect(sanitizeTrack({ nope: true })).toBeNull();
  });
});
