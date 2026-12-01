import { describe, expect, it } from 'vitest';
import { analyzeHeuristic } from '../shared/heuristics';
import { CreateMixRequestSchema, mixStateFromRequest } from '../shared/mix';
import { AnalyzeMoodResponseSchema, type AnalyzeMoodResponse } from '../shared/schema';
import { reducer, type MoodDjState } from '../src/hooks/useMoodDj';
import { addRecentMix, buildCreateMixRequest, buildExport, buildMixState, mixIdFromLocation, mixTrackOf, readInjectedMixError, recentFromMix, resultFromMix } from '../src/lib/mixes';

function response(text: string, extra: Partial<AnalyzeMoodResponse> = {}): AnalyzeMoodResponse {
  return AnalyzeMoodResponseSchema.parse({
    ...analyzeHeuristic(text).analysis,
    engine: 'heuristic',
    latency_ms: 4,
    cached: false,
    track_status: 'pending',
    track: null,
    meme_url: null,
    legacy_emotion: null,
    ...extra,
  });
}

const TRACK = {
  track_name: 'Fun &amp; Games',
  artist: 'Band',
  youtube_url: 'https://www.youtube.com/watch?v=abcdefghijk',
  youtube_music_url: null,
  embed_url: 'https://www.youtube.com/embed/abcdefghijk',
  thumbnail: null,
  video_id: null,
  published_at: null,
};

const initial = (): MoodDjState => ({
  phase: 'idle',
  lastText: null,
  result: null,
  resultText: null,
  resultSeq: 0,
  controls: null,
  origin: 'live',
  shared: null,
  pipeline: null,
  error: null,
  startedAt: null,
  server: 'connecting',
  engines: null,
  track: { phase: 'idle', track: null, memeUrl: null, startedAt: null },
  history: { status: 'ready', items: [] },
  mixes: [],
});

describe('client mix helpers', () => {
  it('reads /mix/:id and ?mix= routes', () => {
    expect(mixIdFromLocation({ pathname: '/mix/aB3_-x9Z', search: '' })).toBe('aB3_-x9Z');
    expect(mixIdFromLocation({ pathname: '/mix/aB3_-x9Z/', search: '' })).toBe('aB3_-x9Z');
    expect(mixIdFromLocation({ pathname: '/', search: '?mix=1abc' })).toBe('1abc');
    expect(mixIdFromLocation({ pathname: '/', search: '' })).toBeNull();
    expect(mixIdFromLocation({ pathname: '/mix/%E0%A4%A', search: '' })).toBeNull();
    expect(mixIdFromLocation({ pathname: `/mix/${'a'.repeat(7000)}`, search: '' })).toBeNull();
  });

  it('share payload: entities decoded, video id recovered, text optional', () => {
    expect(mixTrackOf(TRACK)).toEqual({ track_name: 'Fun & Games', artist: 'Band', video_id: 'abcdefghijk' });
    const r = response('so happy!!');
    const withText = buildCreateMixRequest({ result: r, text: 'so happy!!', track: TRACK, controls: null, includeText: true });
    const without = buildCreateMixRequest({ result: r, text: 'so happy!!', track: null, controls: null, includeText: false });
    expect(withText.text).toBe('so happy!!');
    expect(without.text).toBeNull();
    // What the client sends is exactly what the server accepts.
    expect(CreateMixRequestSchema.safeParse(withText).success).toBe(true);
    expect(CreateMixRequestSchema.safeParse(without).success).toBe(true);
  });

  it('a shared mix renders like the live result it came from', () => {
    const r = response('rainy night, missing you', { track_status: 'ready', track: TRACK });
    const input = { result: r, text: 'rainy night, missing you', track: TRACK, controls: { bpm: 90, drive: 0.4, tone: 0.5 }, includeText: true };
    const mix = buildMixState(input);
    const back = resultFromMix(mix);
    expect(AnalyzeMoodResponseSchema.safeParse(back).success).toBe(true);
    expect(back.mood).toBe(r.mood);
    expect(back.tempo_bpm).toBe(r.tempo_bpm);
    expect(back.track?.embed_url).toBe('https://www.youtube.com/embed/abcdefghijk');
    const exp = buildExport(mix, { id: 'aB3_-x9Z', url: 'https://x/mix/aB3_-x9Z' }, new Date('2026-01-01T00:00:00Z'));
    expect(exp).toMatchObject({ format: 'text-mood-dj.mix', format_version: 1, id: 'aB3_-x9Z', exported_at: '2026-01-01T00:00:00.000Z' });
  });

  it('recent mixes: newest first, deduped, a shared mix stays "shared"', () => {
    const mix = mixStateFromRequest(CreateMixRequestSchema.parse({ text: 'hi', analysis: { ...analyzeHeuristic('hi').analysis, engine: 'heuristic' } }));
    let list = addRecentMix([], recentFromMix('a', mix, 'shared'));
    list = addRecentMix(list, recentFromMix('b', mix, 'opened'));
    list = addRecentMix(list, recentFromMix('a', mix, 'opened'));
    expect(list.map((m) => `${m.id}:${m.kind}`)).toEqual(['a:shared', 'b:opened']);
  });
});

describe('useMoodDj reducer (streaming + shared mixes)', () => {
  it('shows the result at `validated`, then resolves the track without a new result', () => {
    let s = reducer(initial(), { type: 'start', text: 'so happy', at: 1000 });
    s = reducer(s, { type: 'stage', stage: 'received', at: 1004 });
    s = reducer(s, { type: 'stage', stage: 'analyzing', at: 1005, engine: 'heuristic' });
    const validated = response('so happy');
    s = reducer(s, { type: 'stage', stage: 'validated', at: 1009 });
    s = reducer(s, { type: 'success', text: 'so happy', data: validated, streamed: true });
    expect(s.phase).toBe('success');
    expect(s.resultSeq).toBe(1);
    expect(s.track.phase).toBe('loading');
    expect(s.pipeline?.stages).toEqual({ received: 4, analyzing: 5, validated: 9 });
    const done = response('so happy', { track_status: 'ready', track: TRACK });
    s = reducer(s, { type: 'resolve', data: done });
    expect(s.resultSeq).toBe(1);
    expect(s.track.phase).toBe('ready');
    expect(s.result?.track_status).toBe('ready');
  });

  it('hydrates a shared mix with its controls, then a live result leaves shared mode', () => {
    const mix = mixStateFromRequest(
      CreateMixRequestSchema.parse({
        text: 'calm and peaceful',
        analysis: { ...analyzeHeuristic('calm and peaceful').analysis, engine: 'heuristic' },
        controls: { bpm: 80, drive: 0.2, tone: 0.3 },
        track: { track_name: 'Song', artist: 'A', video_id: 'abcdefghijk' },
      }),
    );
    const id = 'aB3_-x9Z';
    let s = reducer(initial(), { type: 'shared-loading', id });
    expect(s.shared?.status).toBe('loading');
    s = reducer(s, { type: 'hydrate', id, mix, views: null, storage: 'stateless' });
    expect(s.origin).toBe('shared');
    expect(s.controls).toEqual({ bpm: 80, drive: 0.2, tone: 0.3 });
    expect(s.track.phase).toBe('ready');
    expect(s.resultText).toBe('calm and peaceful');
    // A late stream answer for an older live request must not touch the shared mix.
    expect(reducer(s, { type: 'resolve', data: response('x') })).toBe(s);
    s = reducer(s, { type: 'start', text: 'new words', at: 5 });
    s = reducer(s, { type: 'success', text: 'new words', data: response('new words'), streamed: false });
    expect(s.origin).toBe('live');
    expect(s.shared).toBeNull();
    expect(s.controls).toBeNull();
  });

  it('a broken link shows an error only for the id being opened', () => {
    let s = reducer(initial(), { type: 'shared-loading', id: 'aB3_-x9Z' });
    s = reducer(s, { type: 'shared-error', id: 'other', message: 'nope' });
    expect(s.shared?.status).toBe('loading');
    s = reducer(s, { type: 'shared-error', id: 'aB3_-x9Z', message: 'gone' });
    expect(s.shared).toEqual({ status: 'error', id: 'aB3_-x9Z', message: 'gone' });
  });
});

describe('injected mix error', () => {
  const doc = (text: string | null) => ({ getElementById: () => (text === null ? null : { textContent: text }) }) as unknown as Document;
  it('reads the server reason for the same id only', () => {
    const el = JSON.stringify({ id: 'aB3_-x9Z', status: 404, detail: 'Gone.' });
    expect(readInjectedMixError('aB3_-x9Z', doc(el))).toBe('Gone.');
    expect(readInjectedMixError('zzzzzzzz', doc(el))).toBeNull();
    expect(readInjectedMixError('aB3_-x9Z', doc('not json'))).toBeNull();
    expect(readInjectedMixError('aB3_-x9Z', doc(null))).toBeNull();
  });
});
