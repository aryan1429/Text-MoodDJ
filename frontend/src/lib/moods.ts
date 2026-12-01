/**
 * Display metadata for the app's 8 mood labels. The labels themselves (and
 * normalisation) live in shared/constants.ts, names, taglines and colours in
 * shared/moodTheme.ts, so the API, the OG card and the UI agree.
 */
import { MOOD_KEYS, normalizeMood, type MoodKey } from '../../shared/constants';
import { MOOD_THEME } from '../../shared/moodTheme';

export { MOOD_KEYS, normalizeMood };
export type { MoodKey };

export type MoodMeta = {
  key: MoodKey;
  label: string;
  tagline: string;
  emoji: string;
};

const EMOJI: Record<MoodKey, string> = {
  joy: '☀️',
  love: '💗',
  sadness: '🌧️',
  anger: '🔥',
  fear: '🌑',
  surprise: '✨',
  disgust: '🌀',
  neutral: '🎧',
};

export const MOODS: Record<MoodKey, MoodMeta> = Object.fromEntries(
  MOOD_KEYS.map((key) => [key, { key, label: MOOD_THEME[key].label, tagline: MOOD_THEME[key].tagline, emoji: EMOJI[key] }]),
) as Record<MoodKey, MoodMeta>;

/** The page-level accent: `idle` (brand colour) until the first result, then the detected mood. */
export type PageMood = MoodKey | 'idle';
