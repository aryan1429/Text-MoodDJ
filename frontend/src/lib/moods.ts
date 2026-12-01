/**
 * Display metadata for the app's 8 mood labels. The labels themselves (and
 * normalisation) live in shared/constants.ts so the API and the UI agree.
 */
import { MOOD_KEYS, normalizeMood, type MoodKey } from '../../shared/constants';

export { MOOD_KEYS, normalizeMood };
export type { MoodKey };

export type MoodMeta = {
  key: MoodKey;
  label: string;
  tagline: string;
  emoji: string;
};

export const MOODS: Record<MoodKey, MoodMeta> = {
  joy:      { key: 'joy',      label: 'Joy',      tagline: 'Bright and upbeat',     emoji: '☀️' },
  love:     { key: 'love',     label: 'Love',     tagline: 'Warm and tender',       emoji: '💗' },
  sadness:  { key: 'sadness',  label: 'Sadness',  tagline: 'Slow and reflective',   emoji: '🌧️' },
  anger:    { key: 'anger',    label: 'Anger',    tagline: 'Loud and driving',      emoji: '🔥' },
  fear:     { key: 'fear',     label: 'Fear',     tagline: 'Dark and tense',        emoji: '🌑' },
  surprise: { key: 'surprise', label: 'Surprise', tagline: 'Bright and unexpected', emoji: '✨' },
  disgust:  { key: 'disgust',  label: 'Disgust',  tagline: 'Gritty and raw',        emoji: '🌀' },
  neutral:  { key: 'neutral',  label: 'Neutral',  tagline: 'Even and easygoing',    emoji: '🎧' },
};

/** The page-level accent: `idle` (brand colour) until the first result, then the detected mood. */
export type PageMood = MoodKey | 'idle';
