import type { SynthPreset } from '../../shared/constants';

/** Oscillator shapes used (a subset of the DOM OscillatorType, declared here so Node tests type-check). */
export type Wave = 'sine' | 'square' | 'sawtooth' | 'triangle';

/** Sound design per synth preset (see engine.ts for how each field is used). */
export type PresetSound = {
  label: string;
  padWave: Wave;
  /** Detune between the two oscillators of each pad voice, in cents. */
  padDetune: number;
  /** Base cutoff of the pad low-pass before valence and tone are applied. */
  padCutoff: number;
  padGain: number;
  /** MIDI note of the C the pad chords are built on. */
  padBase: number;
  padAttack: number;
  lfoRate: number;
  lfoDepth: number;
  arpWave: Wave;
  arpGain: number;
  arpDecay: number;
  arpOctaves: number;
  bassGain: number;
  drumGain: number;
  reverbSeconds: number;
  reverbWet: number;
};

export const PRESET_SOUNDS: Record<SynthPreset, PresetSound> = {
  'warm-pad': {
    label: 'Warm pad',
    padWave: 'sawtooth', padDetune: 9, padCutoff: 1300, padGain: 0.075, padBase: 48, padAttack: 1.2,
    lfoRate: 0.11, lfoDepth: 420,
    arpWave: 'triangle', arpGain: 0.07, arpDecay: 0.45, arpOctaves: 1,
    bassGain: 0.16, drumGain: 0.5, reverbSeconds: 3.6, reverbWet: 0.36,
  },
  'neon-arp': {
    label: 'Neon arp',
    padWave: 'sawtooth', padDetune: 12, padCutoff: 1900, padGain: 0.055, padBase: 48, padAttack: 0.35,
    lfoRate: 0.25, lfoDepth: 700,
    arpWave: 'square', arpGain: 0.06, arpDecay: 0.16, arpOctaves: 2,
    bassGain: 0.2, drumGain: 0.95, reverbSeconds: 2.4, reverbWet: 0.24,
  },
  'rain-keys': {
    label: 'Rain keys',
    padWave: 'triangle', padDetune: 6, padCutoff: 1100, padGain: 0.09, padBase: 48, padAttack: 1.6,
    lfoRate: 0.07, lfoDepth: 260,
    arpWave: 'sine', arpGain: 0.11, arpDecay: 0.9, arpOctaves: 2,
    bassGain: 0.12, drumGain: 0.4, reverbSeconds: 4.8, reverbWet: 0.46,
  },
  'dark-drone': {
    label: 'Dark drone',
    padWave: 'sawtooth', padDetune: 15, padCutoff: 620, padGain: 0.085, padBase: 36, padAttack: 2.2,
    lfoRate: 0.05, lfoDepth: 300,
    arpWave: 'sine', arpGain: 0.06, arpDecay: 0.7, arpOctaves: 1,
    bassGain: 0.22, drumGain: 0.55, reverbSeconds: 5.5, reverbWet: 0.48,
  },
  'sunrise-pluck': {
    label: 'Sunrise pluck',
    padWave: 'triangle', padDetune: 7, padCutoff: 1700, padGain: 0.07, padBase: 48, padAttack: 0.9,
    lfoRate: 0.14, lfoDepth: 380,
    arpWave: 'triangle', arpGain: 0.1, arpDecay: 0.28, arpOctaves: 2,
    bassGain: 0.15, drumGain: 0.7, reverbSeconds: 2.8, reverbWet: 0.3,
  },
  'pulse-drive': {
    label: 'Pulse drive',
    padWave: 'square', padDetune: 10, padCutoff: 1200, padGain: 0.05, padBase: 48, padAttack: 0.2,
    lfoRate: 0.5, lfoDepth: 600,
    arpWave: 'sawtooth', arpGain: 0.06, arpDecay: 0.12, arpOctaves: 1,
    bassGain: 0.26, drumGain: 1, reverbSeconds: 1.8, reverbWet: 0.16,
  },
};
