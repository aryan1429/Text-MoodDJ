/**
 * Constants shared by the serverless API (frontend/api) and the web app
 * (frontend/src). Keep this file free of DOM and Node-only APIs.
 */

export const APP_VERSION = '2.0.0';

/** Bumped whenever the heuristic lexicon or scoring changes (part of the cache key). */
export const HEURISTIC_VERSION = 'lex-2';

export const TEXT_MIN = 1;
export const TEXT_MAX = 2000;

/** The app's mood labels: the 8 the legacy backend can return. */
export const MOOD_KEYS = ['joy', 'love', 'sadness', 'anger', 'fear', 'surprise', 'disgust', 'neutral'] as const;
export type MoodKey = (typeof MOOD_KEYS)[number];

export const SYNTH_PRESETS = [
  'warm-pad',
  'neon-arp',
  'rain-keys',
  'dark-drone',
  'sunrise-pluck',
  'pulse-drive',
] as const;
export type SynthPreset = (typeof SYNTH_PRESETS)[number];

export const ENGINES = ['groq-llm', 'heuristic'] as const;
export type EngineName = (typeof ENGINES)[number];

export const TEMPO_MIN = 60;
export const TEMPO_MAX = 180;
export const REASONING_MAX = 200;
export const GENRE_TAGS_MAX = 4;
export const KEYWORDS_MAX = 8;

export const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

const MOOD_ALIASES: Record<string, MoodKey> = {
  happy: 'joy',
  happiness: 'joy',
  excited: 'joy',
  excitement: 'joy',
  calm: 'neutral',
  sad: 'sadness',
  angry: 'anger',
  rage: 'anger',
  scared: 'fear',
  anxious: 'fear',
  anxiety: 'fear',
  surprised: 'surprise',
  disgusted: 'disgust',
  romantic: 'love',
  romance: 'love',
};

/** Maps a raw label to one of the app's moods, or null when it is not recognisable. */
export function parseMood(raw: unknown): MoodKey | null {
  if (typeof raw !== 'string') return null;
  const k = raw.trim().toLowerCase();
  if ((MOOD_KEYS as readonly string[]).includes(k)) return k as MoodKey;
  return MOOD_ALIASES[k] ?? null;
}

/** Like parseMood, but unknown labels fall back to `neutral`. */
export function normalizeMood(raw: unknown): MoodKey {
  return parseMood(raw) ?? 'neutral';
}

/**
 * Text sent to the legacy Render backend to fetch a track for a mood. Each was
 * verified against backend/mood_simple.py to return the intended label, so the
 * legacy track always matches the mood our engine picked. No user text leaves
 * our server.
 */
export const LEGACY_SEED_TEXT: Record<MoodKey, string> = {
  joy: 'Sunny morning, coffee in hand, feeling great',
  love: 'First date tonight and I have a huge crush',
  sadness: 'Rainy night, missing someone, feeling blue',
  anger: 'Stuck in traffic and absolutely furious',
  fear: 'Nervous before my exam tomorrow',
  surprise: 'Plot twist: I did not see that coming',
  disgust: 'That leftover smell is gross',
  neutral: 'Just a regular Tuesday afternoon',
};
