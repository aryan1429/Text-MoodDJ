/**
 * Mood metadata for the 8 labels the live backend can return
 * (backend/mood_simple.py). The profile values describe the *typical sound*
 * used for each mood; they are not measured from the user's text.
 * Tags mirror the YouTube search terms the backend uses per mood.
 */

export const MOOD_KEYS = [
  'joy',
  'love',
  'sadness',
  'anger',
  'fear',
  'surprise',
  'disgust',
  'neutral',
] as const;

export type MoodKey = (typeof MOOD_KEYS)[number];

export type MoodMeta = {
  key: MoodKey;
  label: string;
  tagline: string;
  emoji: string;
  energy: number;
  tempo: number;
  brightness: number;
  tags: [string, string, string];
};

export const MOODS: Record<MoodKey, MoodMeta> = {
  joy:      { key: 'joy',      label: 'Joy',      tagline: 'Bright and upbeat',     emoji: '☀️', energy: 8, tempo: 7, brightness: 9, tags: ['upbeat', 'feel-good', 'celebration'] },
  love:     { key: 'love',     label: 'Love',     tagline: 'Warm and tender',       emoji: '💗', energy: 4, tempo: 4, brightness: 8, tags: ['romantic', 'soulful', 'ballads'] },
  sadness:  { key: 'sadness',  label: 'Sadness',  tagline: 'Slow and reflective',   emoji: '🌧️', energy: 2, tempo: 2, brightness: 2, tags: ['melancholy', 'emotional', 'slowed'] },
  anger:    { key: 'anger',    label: 'Anger',    tagline: 'Loud and driving',      emoji: '🔥', energy: 9, tempo: 8, brightness: 2, tags: ['rock', 'metal', 'intense'] },
  fear:     { key: 'fear',     label: 'Fear',     tagline: 'Dark and tense',        emoji: '🌑', energy: 5, tempo: 4, brightness: 2, tags: ['dark ambient', 'atmospheric', 'suspense'] },
  surprise: { key: 'surprise', label: 'Surprise', tagline: 'Bright and unexpected', emoji: '✨', energy: 8, tempo: 7, brightness: 7, tags: ['electronic', 'uplifting', 'exciting'] },
  disgust:  { key: 'disgust',  label: 'Disgust',  tagline: 'Gritty and raw',        emoji: '🌀', energy: 7, tempo: 6, brightness: 2, tags: ['alternative', 'grunge', 'rock'] },
  neutral:  { key: 'neutral',  label: 'Neutral',  tagline: 'Even and easygoing',    emoji: '🎧', energy: 4, tempo: 4, brightness: 5, tags: ['lo-fi', 'chill', 'ambient'] },
};

const ALIASES: Record<string, MoodKey> = {
  happy: 'joy',
  sad: 'sadness',
  angry: 'anger',
  scared: 'fear',
};

export function normalizeMood(raw: string | null | undefined): MoodKey {
  const k = (raw ?? '').trim().toLowerCase();
  if ((MOOD_KEYS as readonly string[]).includes(k)) return k as MoodKey;
  return ALIASES[k] ?? 'neutral';
}

/**
 * The page-level accent: `idle` (brand colour) until the first result, then
 * the detected mood. The backend's `confidence` is deliberately not shown: the
 * keyword detector returns a random number in a fixed range per mood, so it
 * is not a measurement (DESIGN_SYSTEM §1.3).
 */
export type PageMood = MoodKey | 'idle';

export type ProfileAxis = 'energy' | 'tempo' | 'brightness';

export function profileWord(axis: ProfileAxis, v: number): string {
  if (axis === 'energy') return v <= 3 ? 'Low' : v <= 6 ? 'Medium' : 'High';
  if (axis === 'tempo') {
    if (v <= 3) return 'Slow';
    if (v === 4) return 'Relaxed';
    if (v <= 6) return 'Mid';
    if (v === 7) return 'Upbeat';
    return 'Driving';
  }
  return v <= 3 ? 'Dark' : v <= 6 ? 'Mixed' : 'Bright';
}
