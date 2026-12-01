/**
 * Deterministic heuristic mood engine. Always available (no keys, no network).
 *
 * 1. Tokenise into words, emoji and clause punctuation.
 * 2. Match multi-word phrases first, then whole words (with elongation
 *    repair, "sooo" -> "so") and emoji against the lexicon.
 * 3. Each hit is weighted by intensifiers / diminishers in the two words
 *    before it, by caps, and flipped by a negator up to three words before
 *    it in the same clause ("not happy" -> sadness, "not scared" -> calm).
 * 4. Category scores pick the mood; weighted valence and arousal, shrunk
 *    toward neutral for thin evidence, give valence and energy.
 * 5. Punctuation, caps, elongation, emoji and intensifiers give an
 *    intensity score that lifts energy.
 * 6. music.ts turns (mood, valence, energy, text hash) into tempo, key,
 *    genres and a synth preset.
 */
import { KEYWORDS_MAX, REASONING_MAX, type MoodKey } from './constants.js';
import {
  DIMINISHERS,
  DIMINISHER_BIGRAMS,
  EMOJI_MAP,
  INTENSIFIERS,
  MAX_PHRASE_TOKENS,
  NEGATION_FLIP,
  NEGATORS,
  PHRASE_MAP,
  WORDS,
  type Category,
  type LexEntry,
} from './lexicon.js';
import { clamp, energyWord, musicFor, round2, truncate, valenceWord } from './music.js';
import type { MoodAnalysis } from './schema.js';

type Token =
  | { kind: 'word'; raw: string; norm: string; start: number; end: number }
  | { kind: 'emoji'; raw: string; start: number; end: number }
  | { kind: 'punct'; raw: string; start: number; end: number };

const TOKEN_RE = /([\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*)|(\p{Extended_Pictographic})|([.!?;:,]+)/gu;

/** Lowercases and drops apostrophes so "Don’t" and "dont" compare equal. */
function normWord(raw: string): string {
  return raw.toLowerCase().replace(/['’]/g, '');
}

export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    const start = m.index ?? 0;
    const raw = m[0];
    const end = start + raw.length;
    if (m[1]) out.push({ kind: 'word', raw, norm: normWord(raw), start, end });
    else if (m[2]) out.push({ kind: 'emoji', raw, start, end });
    else out.push({ kind: 'punct', raw, start, end });
  }
  return out;
}

const ELONGATED = /(\p{L})\1{2,}/u;

/** Contrastive conjunctions: the clause after the last one outweighs the one before it. */
const CONTRAST = new Set(['but', 'however']);

/** Phrase keys with apostrophes removed, to match normalised tokens ("didn’t" -> "didnt"). */
const PHRASES = new Map([...PHRASE_MAP].map(([k, v]) => [k.replace(/['’]/g, ''), v]));

/** Finds a lexicon entry for a word, repairing elongation ("happyyy") and plural "s". */
function lookupWord(norm: string): { entry: LexEntry; elongated: boolean } | null {
  const direct = WORDS.get(norm);
  if (direct) return { entry: direct, elongated: false };
  const elongated = ELONGATED.test(norm);
  if (elongated) {
    for (const cand of [norm.replace(/(\p{L})\1{2,}/gu, '$1$1'), norm.replace(/(\p{L})\1{2,}/gu, '$1')]) {
      const e = WORDS.get(cand);
      if (e) return { entry: e, elongated: true };
    }
  }
  if (norm.length > 4 && norm.endsWith('s')) {
    const e = WORDS.get(norm.slice(0, -1));
    if (e) return { entry: e, elongated };
  }
  return null;
}

function collapse(norm: string): string {
  return norm.replace(/(\p{L})\1{2,}/gu, '$1');
}

function isCaps(raw: string): boolean {
  return raw.length >= 3 && /\p{Lu}/u.test(raw) && raw === raw.toUpperCase() && raw !== raw.toLowerCase();
}

type Hit = {
  cat: Category;
  v: number;
  a: number;
  w: number;
  negated: boolean;
  /** Text span (lowercased) shown and highlighted as the keyword. */
  keyword: string;
  start: number;
};

export type HeuristicDetail = {
  analysis: MoodAnalysis;
  scores: Record<Category, number>;
};

const CATEGORY_TO_MOOD: Record<Category, MoodKey> = {
  joy: 'joy',
  love: 'love',
  sadness: 'sadness',
  anger: 'anger',
  fear: 'fear',
  surprise: 'surprise',
  disgust: 'disgust',
  calm: 'neutral',
};

/** Tie-break order: the more specific / stronger reading wins. */
const CATEGORY_ORDER: Category[] = ['anger', 'fear', 'disgust', 'sadness', 'love', 'surprise', 'joy', 'calm'];

/** Evidence below this total weight is too thin to call a mood. */
const MIN_EVIDENCE = 0.35;
/** Pseudo-weight that shrinks valence/energy toward neutral when evidence is thin. */
const PRIOR = 0.6;

export function analyzeHeuristic(text: string): HeuristicDetail {
  const tokens = tokenize(text);
  const words = tokens.map((t, i) => ({ t, i })).filter((x) => x.t.kind === 'word');

  // Index of the clause each token belongs to (clause punctuation starts a new one).
  const clause: number[] = [];
  let c = 0;
  for (const t of tokens) {
    if (t.kind === 'punct') c++;
    clause.push(c);
  }

  const consumed = new Set<number>(); // token indexes used by phrases or as negators
  const hits: Hit[] = [];
  let intensifierCount = 0;
  let capsCount = 0;
  let elongatedCount = 0;
  let emojiCount = 0;

  // Phrases (longest first) over consecutive word tokens.
  for (let wi = 0; wi < words.length; wi++) {
    for (let n = Math.min(MAX_PHRASE_TOKENS, words.length - wi); n >= 2; n--) {
      const span = words.slice(wi, wi + n);
      if (span.some((s) => consumed.has(s.i))) continue;
      if (clause[span[0].i] !== clause[span[n - 1].i]) continue;
      const key = span.map((s) => collapse((s.t as { norm: string }).norm)).join(' ');
      const entry = PHRASES.get(key);
      if (!entry) continue;
      span.forEach((s) => consumed.add(s.i));
      const first = span[0].t;
      const last = span[n - 1].t;
      hits.push({ ...entry, negated: false, keyword: text.slice(first.start, last.end).toLowerCase(), start: first.start });
      wi += n - 1;
      break;
    }
  }

  const prevWords = (wi: number, k: number) => {
    const out: { norm: string; i: number }[] = [];
    for (let j = wi - 1; j >= 0 && out.length < k; j--) {
      const w = words[j];
      if (clause[w.i] !== clause[words[wi].i]) break;
      out.push({ norm: (w.t as { norm: string }).norm, i: w.i });
    }
    return out; // nearest first
  };

  for (let wi = 0; wi < words.length; wi++) {
    const { t, i } = words[wi];
    if (t.kind !== 'word') continue;
    if (isCaps(t.raw)) capsCount++;
    if (ELONGATED.test(t.norm)) elongatedCount++;
    if (INTENSIFIERS.has(collapse(t.norm))) intensifierCount++;
    if (consumed.has(i)) continue;
    const found = lookupWord(t.norm);
    if (!found) continue;

    let w = found.entry.w;
    const prev = prevWords(wi, 3);
    const p1 = prev[0]?.norm;
    const p2 = prev[1]?.norm;
    if (p1 && INTENSIFIERS.has(collapse(p1))) w *= p2 && INTENSIFIERS.has(collapse(p2)) ? 1.8 : 1.5;
    else if (p1 && (DIMINISHERS.has(p1) || (p2 && DIMINISHER_BIGRAMS.has(`${p2} ${p1}`)))) w *= 0.6;
    if (isCaps(t.raw)) w *= 1.2;
    if (found.elongated) w *= 1.15;

    const neg = prev.find((p) => NEGATORS.has(p.norm) && !consumed.has(p.i));
    let { cat, v, a } = found.entry;
    let keyword = t.raw.toLowerCase();
    let start = t.start;
    if (neg) {
      cat = NEGATION_FLIP[cat];
      v = -v * 0.5;
      a = 0.3 + (a - 0.3) * 0.4;
      w *= 0.5;
      const negTok = tokens[neg.i];
      const span = text.slice(negTok.start, t.end).toLowerCase();
      if (span.length <= 40) {
        keyword = span;
        start = negTok.start;
      }
    }
    hits.push({ cat, v, a, w, negated: !!neg, keyword, start });
  }

  for (const t of tokens) {
    if (t.kind !== 'emoji') continue;
    emojiCount++;
    const entry = EMOJI_MAP.get(t.raw);
    if (entry) hits.push({ ...entry, negated: false, keyword: t.raw, start: t.start });
  }

  // Contrast ("tired, but proud"): what follows the last "but" / "however" carries the
  // feeling, what comes before it is the concession (VADER's rule: x1.5 after, x0.5 before).
  const pivot = [...tokens].reverse().find((t) => t.kind === 'word' && CONTRAST.has(t.norm));
  if (pivot && hits.some((h) => h.start > pivot.start) && hits.some((h) => h.start < pivot.start)) {
    for (const h of hits) h.w *= h.start > pivot.start ? 1.5 : 0.5;
  }

  // Intensity from emphasis cues.
  const exclaims = (text.match(/!/g) ?? []).length;
  const interrobang = /[?!]{2,}/.test(text) ? 1 : 0;
  const intensity = round2(
    clamp(
      Math.min(exclaims, 4) * 0.1 +
        Math.min(capsCount, 3) * 0.12 +
        Math.min(elongatedCount, 3) * 0.08 +
        Math.min(emojiCount, 4) * 0.05 +
        Math.min(intensifierCount, 3) * 0.08 +
        interrobang * 0.05,
      0,
      1,
    ),
  );

  const scores: Record<Category, number> = {
    joy: 0, love: 0, sadness: 0, anger: 0, fear: 0, surprise: 0, disgust: 0, calm: 0,
  };
  let sumW = 0;
  let sumWV = 0;
  let sumWA = 0;
  for (const h of hits) {
    scores[h.cat] += h.w;
    sumW += h.w;
    sumWV += h.w * h.v;
    sumWA += h.w * h.a;
  }

  let best: Category | null = null;
  for (const cat of CATEGORY_ORDER) {
    if (scores[cat] > 0 && (best === null || scores[cat] > scores[best] + 1e-9)) best = cat;
  }
  const mood: MoodKey = best && sumW >= MIN_EVIDENCE ? CATEGORY_TO_MOOD[best] : 'neutral';

  const conf = sumW / (sumW + PRIOR);
  const valence = round2(clamp(0.5 + 0.5 * (sumW > 0 ? sumWV / (sumW + PRIOR) : 0), 0, 1));
  const arousal = sumW > 0 ? sumWA / sumW : 0.4;
  const baseEnergy = sumW > 0 ? 0.4 + (arousal - 0.4) * conf : 0.35;
  const energy = round2(clamp(baseEnergy + 0.3 * intensity, 0, 1));

  const keywords: string[] = [];
  for (const h of [...hits].sort((x, y) => x.start - y.start)) {
    if (!keywords.includes(h.keyword)) keywords.push(h.keyword);
    if (keywords.length >= KEYWORDS_MAX) break;
  }
  const negations = hits.filter((h) => h.negated).length;

  const music = musicFor(mood, valence, energy, text);

  return {
    scores,
    analysis: {
      mood,
      valence,
      energy,
      ...music,
      reasoning_summary: summarize(keywords, negations, intensity, valence, energy),
      signals: { keywords, negations, intensity },
    },
  };
}

function summarize(keywords: string[], negations: number, intensity: number, valence: number, energy: number): string {
  const tone = `${valenceWord(valence)}, ${energyWord(energy)}`;
  if (keywords.length === 0) {
    const base = 'No mood words from the lexicon, so it reads as neutral';
    return truncate(intensity >= 0.25 ? `${base}; punctuation and caps lifted the energy.` : `${base}.`, REASONING_MAX);
  }
  const shown = keywords.slice(0, 3).map((k) => `“${k}”`).join(', ');
  const more = keywords.length > 3 ? ` +${keywords.length - 3} more` : '';
  const neg = negations ? `; ${negations} negation${negations > 1 ? 's' : ''} flipped meaning` : '';
  const emph = intensity >= 0.25 ? '; emphasis raised the energy' : '';
  return truncate(`Lexicon matched ${shown}${more}${neg}${emph}. Reads as ${tone}.`, REASONING_MAX);
}
