/**
 * Mood names and colours shared by the web app and the server-rendered
 * surfaces (the /mix/:id page head and the /api/og card). The hex values are
 * the same as the mood tokens in src/styles/tokens.css (DESIGN_SYSTEM §2.2);
 * keep the two in sync.
 */
import type { MoodKey } from './constants.js';

export type MoodTheme = {
  label: string;
  tagline: string;
  /** Accent (`--accent`). */
  accent: string;
  /** Accent for text on dark surfaces (`--accent-text`). */
  text: string;
  /** Soft tint (`--accent-soft`). */
  soft: string;
  /** Ambient glow (`--glow`). */
  glow: string;
};

export const MOOD_THEME: Record<MoodKey, MoodTheme> = {
  joy: { label: 'Joy', tagline: 'Bright and upbeat', accent: '#F5C542', text: '#F7D06A', soft: '#38352A', glow: '#352E1B' },
  love: { label: 'Love', tagline: 'Warm and tender', accent: '#FF6B9A', text: '#FF8DB1', soft: '#392836', glow: '#371E2A' },
  sadness: { label: 'Sadness', tagline: 'Slow and reflective', accent: '#5B9DFF', text: '#86B7FF', soft: '#222F44', glow: '#19273D' },
  anger: { label: 'Anger', tagline: 'Loud and driving', accent: '#FF5A4E', text: '#FF8A80', soft: '#39262C', glow: '#371B1D' },
  fear: { label: 'Fear', tagline: 'Dark and tense', accent: '#A78BFA', text: '#BFAAFC', soft: '#2D2C44', glow: '#27243C' },
  surprise: { label: 'Surprise', tagline: 'Bright and unexpected', accent: '#22D3EE', text: '#5EE3F5', soft: '#1A3642', glow: '#0F313A' },
  disgust: { label: 'Disgust', tagline: 'Gritty and raw', accent: '#9CCB3B', text: '#B5DA6A', soft: '#2B3529', glow: '#252F19' },
  neutral: { label: 'Neutral', tagline: 'Even and easygoing', accent: '#9AA4B2', text: '#B8C0CB', soft: '#2B303A', glow: '#25282F' },
};

/** Brand accent used before any mood is known. */
export const BRAND_THEME: MoodTheme = {
  label: 'Text Mood DJ',
  tagline: 'Turn your mood into music',
  accent: '#E879F9',
  text: '#F0A6FB',
  soft: '#36243F',
  glow: '#361D3D',
};

/** Display names of the synth presets (the audio engine's sound design lives in src/audio/presets.ts). */
export const PRESET_LABELS = {
  'warm-pad': 'Warm pad',
  'neon-arp': 'Neon arp',
  'rain-keys': 'Rain keys',
  'dark-drone': 'Dark drone',
  'sunrise-pluck': 'Sunrise pluck',
  'pulse-drive': 'Pulse drive',
} as const;
