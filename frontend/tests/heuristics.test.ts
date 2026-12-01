import { describe, expect, it } from 'vitest';
import { LEGACY_SEED_TEXT, MOOD_KEYS, type MoodKey } from '../shared/constants';
import { analyzeHeuristic, tokenize } from '../shared/heuristics';
import { MoodAnalysisSchema } from '../shared/schema';

const run = (t: string) => analyzeHeuristic(t).analysis;

describe('tokenize', () => {
  it('splits words, emoji and clause punctuation with offsets', () => {
    const toks = tokenize("Don’t stop!! 😭 ok");
    expect(toks.map((t) => t.kind)).toEqual(['word', 'word', 'punct', 'emoji', 'word']);
    expect(toks[0]).toMatchObject({ raw: 'Don’t', norm: 'dont', start: 0, end: 5 });
  });
});

describe('analyzeHeuristic: mood labels', () => {
  const cases: [string, MoodKey][] = [
    ['I am so happy today', 'joy'],
    ['I love you more than anything', 'love'],
    ['I feel sad and lonely tonight', 'sadness'],
    ['I am absolutely furious with this', 'anger'],
    ['I am terrified of tomorrow', 'fear'],
    ['Wow, I did not expect that, totally shocked', 'surprise'],
    ['That is gross and disgusting', 'disgust'],
    ['The meeting is at 3pm in room 4', 'neutral'],
    ['Calm and peaceful evening by the lake', 'neutral'],
  ];
  it.each(cases)('%s -> %s', (text, mood) => {
    expect(run(text).mood).toBe(mood);
  });

  it('every legacy seed text maps to its own mood (track lookups stay consistent)', () => {
    for (const mood of MOOD_KEYS) expect(run(LEGACY_SEED_TEXT[mood]).mood).toBe(mood);
  });
});

describe('whole-word matching (legacy substring misreads)', () => {
  it('does not read "downloading" as sadness', () => {
    expect(run('Downloading files for work').mood).toBe('neutral');
  });
  it('does not read "moved" as joy, and catches "fed up"', () => {
    const a = run('The meeting got moved again and I am honestly fed up');
    expect(a.mood).toBe('anger');
    expect(a.signals.keywords).toContain('fed up');
  });
  it('does not read "windows down" as sadness', () => {
    expect(run('calm and peaceful, windows down').mood).toBe('neutral');
  });
  it('does not match "sad" inside "crusade"', () => {
    expect(run('The crusade continues').signals.keywords).toEqual([]);
  });
});

describe('negation, intensifiers, emphasis', () => {
  it('flips "not happy" toward sadness and counts the negation', () => {
    const a = run('I am not happy about this');
    expect(a.mood).toBe('sadness');
    expect(a.valence).toBeLessThan(0.5);
    expect(a.signals.negations).toBe(1);
    expect(a.signals.keywords).toContain('not happy');
  });
  it('reads "not scared" as calm (neutral), not fear', () => {
    expect(run('Honestly I am not scared at all').mood).toBe('neutral');
  });
  it('negation does not cross a clause boundary', () => {
    const a = run('Not today. I am happy');
    expect(a.mood).toBe('joy');
    expect(a.signals.negations).toBe(0);
  });
  it('treats "never been happier" as joy (phrase beats negation)', () => {
    expect(run('I have never been happier').mood).toBe('joy');
  });
  it('intensifiers raise valence magnitude', () => {
    expect(run('I am extremely happy').valence).toBeGreaterThan(run('I am happy').valence);
  });
  it('diminishers lower it', () => {
    expect(run('I am a bit sad').valence).toBeGreaterThan(run('I am sad').valence);
  });
  it('punctuation, caps, elongation and emoji raise intensity and energy', () => {
    const calm = run('i am happy');
    const loud = run('I AM SOOO HAPPY!!! 🎉🎉');
    expect(loud.signals.intensity).toBeGreaterThan(0.4);
    expect(loud.energy).toBeGreaterThan(calm.energy);
    expect(loud.mood).toBe('joy');
  });
  it('repairs elongated words', () => {
    expect(run('happyyyy').signals.keywords).toEqual(['happyyyy']);
  });
  it('reads emoji', () => {
    expect(run('😭😭').mood).toBe('sadness');
    expect(run('😍').mood).toBe('love');
  });
});

describe('musical parameters', () => {
  it('is deterministic for the same text', () => {
    expect(run('Rainy night, missing someone')).toEqual(run('Rainy night, missing someone'));
  });
  it('picks major for positive and minor for negative valence', () => {
    expect(run('so happy and grateful').key_scale).toMatch(/ major$/);
    expect(run('heartbroken and hopeless').key_scale).toMatch(/ minor$/);
  });
  it('tempo follows energy', () => {
    expect(run('furious!!! I HATE this').tempo_bpm).toBeGreaterThan(run('sleepy and calm').tempo_bpm);
  });
  it('maps moods to presets', () => {
    expect(run('I am furious').synth_preset).toBe('pulse-drive');
    expect(run('so sad and lonely').synth_preset).toBe('rain-keys');
    expect(run('terrified').synth_preset).toBe('dark-drone');
    expect(run('in love with you').synth_preset).toBe('warm-pad');
    expect(run('SO EXCITED!!!').synth_preset).toBe('neon-arp');
  });
  it('key root depends on the text (hash), not just the mood', () => {
    const roots = new Set(
      ['happy day', 'happy night', 'happy song', 'happy dog', 'happy cat', 'happy me'].map((t) => run(t).key_scale),
    );
    expect(roots.size).toBeGreaterThan(1);
  });
});

describe('output contract', () => {
  const samples = [
    '',
    '   ',
    'a',
    '!!!!!!!!!!!!!!!!!!!!',
    'NOT NOT NOT happy sad angry scared wow gross love calm',
    '🙂'.repeat(200),
    'x'.repeat(2000),
    'Ünïcödé façade naïve café — İstanbul',
  ];
  it.each(samples.map((s) => [s.slice(0, 24), s]))('schema-valid for %j', (_label, text) => {
    const a = run(text);
    expect(() => MoodAnalysisSchema.parse(a)).not.toThrow();
    expect(a.reasoning_summary.length).toBeLessThanOrEqual(200);
  });
  it('summary only names keywords it found', () => {
    const a = run('Stuck in traffic and absolutely furious');
    expect(a.reasoning_summary).toContain('“furious”');
    expect(run('Just a regular Tuesday afternoon').reasoning_summary).toMatch(/^No mood words/);
  });
});

describe('contrast ("but")', () => {
  const mood = (t: string) => analyzeHeuristic(t).analysis.mood;
  it('the clause after "but" carries the feeling', () => {
    expect(mood('Finally finished the marathon in the rain, legs shaking but I feel unstoppable and proud!')).toBe('joy');
    expect(mood('I was happy this morning but now I am scared')).toBe('fear');
    expect(mood('So tired but happy')).toBe('joy');
  });
  it('a lone "but" without mood words on both sides changes nothing', () => {
    expect(mood('but I am furious')).toBe('anger');
  });
});
