import type { MoodKey } from './moods';

export type Preset = { label: string; text: string; mood: MoodKey };

/**
 * Example prompts. Each text was run through backend/mood_simple.py and
 * returns the mood listed here.
 */
export const PRESETS: Preset[] = [
  { label: 'Sunny morning', text: 'Sunny morning, coffee in hand, feeling great', mood: 'joy' },
  { label: 'First date', text: 'First date tonight and I have a huge crush', mood: 'love' },
  { label: 'Rainy night', text: 'Rainy night, missing someone, feeling blue', mood: 'sadness' },
  { label: 'Traffic jam', text: 'Stuck in traffic and absolutely furious', mood: 'anger' },
  { label: 'Exam nerves', text: 'Nervous before my exam tomorrow', mood: 'fear' },
  { label: 'Plot twist', text: 'Plot twist: I did not see that coming', mood: 'surprise' },
  { label: 'Leftovers', text: 'That leftover smell is gross', mood: 'disgust' },
  { label: 'Just Tuesday', text: 'Just a regular Tuesday afternoon', mood: 'neutral' },
];
