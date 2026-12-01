/**
 * Maps a mood reading (mood, valence, energy) to musical parameters.
 * Deterministic: the same inputs and text hash always give the same output.
 * Used by the heuristic engine and to repair incomplete LLM output.
 */
import { NOTE_NAMES, TEMPO_MAX, TEMPO_MIN, type MoodKey, type SynthPreset } from './constants.js';

/** 32-bit FNV-1a over UTF-16 code units. Stable across runtimes. */
export function fnv1a(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Whitespace-collapsed, NFC-normalised text: the identity used for hashing and caching. */
export function canonicalText(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const round2 = (v: number) => Math.round(v * 100) / 100;

const TEMPO_OFFSET: Record<MoodKey, number> = {
  joy: 2,
  love: -4,
  sadness: -6,
  anger: 8,
  fear: -4,
  surprise: 4,
  disgust: 0,
  neutral: -2,
};

/** Tempo rises with energy (68..168 BPM) with a small per-mood nudge. */
export function tempoFor(mood: MoodKey, energy: number): number {
  const bpm = Math.round(68 + clamp(energy, 0, 1) * 100 + TEMPO_OFFSET[mood]);
  return clamp(bpm, TEMPO_MIN, TEMPO_MAX);
}

/** Major for non-negative valence, minor below; the root comes from the text hash. */
export function keyFor(valence: number, hash: number): string {
  const root = NOTE_NAMES[hash % NOTE_NAMES.length];
  return `${root} ${valence >= 0.5 ? 'major' : 'minor'}`;
}

const MOOD_GENRES: Record<MoodKey, readonly [string, string]> = {
  joy: ['dance-pop', 'nu-disco'],
  love: ['r&b', 'neo-soul'],
  sadness: ['ambient piano', 'slowcore'],
  anger: ['industrial', 'drum & bass'],
  fear: ['dark ambient', 'cinematic'],
  surprise: ['electro', 'future bass'],
  disgust: ['grunge', 'noise rock'],
  neutral: ['lo-fi', 'chillhop'],
};

/** Valence/energy quadrants: [high valence, high energy] etc. */
const QUADRANT_GENRES = {
  'hv-he': ['house', 'synth-pop', 'disco'],
  'hv-le': ['bossa nova', 'acoustic', 'chillwave'],
  'lv-he': ['techno', 'breakbeat', 'post-punk'],
  'lv-le': ['downtempo', 'trip-hop', 'neoclassical'],
} as const;

export type Quadrant = keyof typeof QUADRANT_GENRES;

export function quadrantOf(valence: number, energy: number): Quadrant {
  return `${valence >= 0.5 ? 'hv' : 'lv'}-${energy >= 0.5 ? 'he' : 'le'}` as Quadrant;
}

/** Two mood-specific tags plus one quadrant tag chosen by the text hash. */
export function genresFor(mood: MoodKey, valence: number, energy: number, hash: number): string[] {
  const pool = QUADRANT_GENRES[quadrantOf(valence, energy)];
  const extra = pool[(hash >>> 4) % pool.length];
  return Array.from(new Set([...MOOD_GENRES[mood], extra]));
}

export function presetFor(mood: MoodKey, valence: number, energy: number): SynthPreset {
  switch (mood) {
    case 'joy':
      return energy >= 0.55 ? 'neon-arp' : 'sunrise-pluck';
    case 'surprise':
      return 'neon-arp';
    case 'love':
      return 'warm-pad';
    case 'sadness':
      return 'rain-keys';
    case 'anger':
      return 'pulse-drive';
    case 'fear':
      return 'dark-drone';
    case 'disgust':
      return energy >= 0.6 ? 'pulse-drive' : 'dark-drone';
    case 'neutral':
    default:
      if (valence < 0.4) return 'rain-keys';
      return energy >= 0.5 ? 'sunrise-pluck' : 'warm-pad';
  }
}

export function valenceWord(v: number): string {
  if (v >= 0.7) return 'positive';
  if (v >= 0.55) return 'mildly positive';
  if (v > 0.45) return 'balanced';
  if (v > 0.3) return 'mildly negative';
  return 'negative';
}

export function energyWord(e: number): string {
  if (e >= 0.7) return 'high-energy';
  if (e >= 0.45) return 'mid-energy';
  return 'low-energy';
}

export type MusicParams = {
  tempo_bpm: number;
  key_scale: string;
  genre_tags: string[];
  synth_preset: SynthPreset;
};

export function musicFor(mood: MoodKey, valence: number, energy: number, text: string): MusicParams {
  const hash = fnv1a(canonicalText(text).toLowerCase());
  return {
    tempo_bpm: tempoFor(mood, energy),
    key_scale: keyFor(valence, hash),
    genre_tags: genresFor(mood, valence, energy, hash),
    synth_preset: presetFor(mood, valence, energy),
  };
}

/** Trims to `max` characters on a word boundary, adding an ellipsis when cut. */
export function truncate(s: string, max: number): string {
  const t = s.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}
