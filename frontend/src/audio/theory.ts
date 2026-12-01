/**
 * Pure music-theory helpers for the procedural synth (no Web Audio here, so
 * this is unit-tested in Node).
 */

export type Mode = 'major' | 'minor';
export type KeyScale = { root: number; mode: Mode };

const ROOTS: Record<string, number> = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
};

const SCALES: Record<Mode, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
};

/** Chord roots as scale degrees (0-based): I–V–vi–IV and i–VI–III–VII. */
const PROGRESSIONS: Record<Mode, readonly number[]> = {
  major: [0, 4, 5, 3],
  minor: [0, 5, 2, 6],
};

/** "A minor" -> { root: 9, mode: 'minor' }; anything unparseable -> C major. */
export function parseKeyScale(keyScale: string): KeyScale {
  const m = /^\s*([A-G](?:#|b)?)\s+(major|minor)\s*$/i.exec(keyScale);
  if (!m) return { root: 0, mode: 'major' };
  const name = m[1][0].toUpperCase() + m[1].slice(1);
  return { root: ROOTS[name] ?? 0, mode: m[2].toLowerCase() as Mode };
}

export const midiToHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** MIDI note of scale degree `degree` (may exceed 6 or be negative) above `base` (a C). */
export function degreeToMidi(key: KeyScale, degree: number, baseC = 48): number {
  const scale = SCALES[key.mode];
  const octave = Math.floor(degree / 7);
  const idx = ((degree % 7) + 7) % 7;
  return baseC + key.root + octave * 12 + scale[idx];
}

/** Triad (root, third, fifth) on a scale degree, as MIDI notes. */
export function triad(key: KeyScale, degree: number, baseC = 48): [number, number, number] {
  return [degreeToMidi(key, degree, baseC), degreeToMidi(key, degree + 2, baseC), degreeToMidi(key, degree + 4, baseC)];
}

/** Chord for bar-pair `index` of the looping 4-chord progression. */
export function chordAt(key: KeyScale, index: number, baseC = 48): [number, number, number] {
  const prog = PROGRESSIONS[key.mode];
  return triad(key, prog[((index % prog.length) + prog.length) % prog.length], baseC);
}

/** Arpeggio notes over `octaves` octaves of a chord, up then down (no repeated peak). */
export function arpNotes(chord: readonly number[], octaves: number): number[] {
  const up: number[] = [];
  for (let o = 0; o < Math.max(1, octaves); o++) for (const n of chord) up.push(n + 12 * o);
  up.push(chord[0] + 12 * Math.max(1, octaves));
  const down = up.slice(1, -1).reverse();
  return [...up, ...down];
}

export type DrumPattern = {
  /** 16 steps (16th notes) per bar. */
  kick: readonly boolean[];
  /** Hat velocity per step, 0 = silent. */
  hat: readonly number[];
  /** Arp note every N 16th steps (4 = quarters, 2 = eighths, 1 = sixteenths). */
  arpEvery: 1 | 2 | 4;
};

const steps = (on: number[]) => Array.from({ length: 16 }, (_, i) => on.includes(i));

/** Rhythm density follows energy: sparse pulse when low, four-on-the-floor + 16th hats when high. */
export function drumPattern(energy: number): DrumPattern {
  const e = Math.min(1, Math.max(0, energy));
  if (e < 0.25) return { kick: steps([0]), hat: Array(16).fill(0), arpEvery: 4 };
  if (e < 0.5) {
    return { kick: steps([0, 8]), hat: Array.from({ length: 16 }, (_, i) => (i % 4 === 2 ? 0.35 : 0)), arpEvery: 4 };
  }
  if (e < 0.75) {
    return {
      kick: steps([0, 4, 8, 12]),
      hat: Array.from({ length: 16 }, (_, i) => (i % 4 === 2 ? 0.55 : i % 2 === 0 ? 0.25 : 0)),
      arpEvery: 2,
    };
  }
  return {
    kick: steps(e > 0.9 ? [0, 4, 8, 10, 12] : [0, 4, 8, 12]),
    hat: Array.from({ length: 16 }, (_, i) => (i % 4 === 2 ? 0.6 : i % 2 === 0 ? 0.32 : 0.18)),
    arpEvery: 1,
  };
}

/** Tone knob 0..1 -> low-pass cutoff in Hz on an exponential curve (180 Hz .. 16 kHz). */
export function toneToCutoff(tone: number): number {
  const t = Math.min(1, Math.max(0, tone));
  return 180 * (16000 / 180) ** t;
}

/** Volume fader 0..1 -> gain with a perceptual (squared) taper. */
export const faderToGain = (v: number) => Math.min(1, Math.max(0, v)) ** 2;

/** Soft-clip curve for the drive stage (computed once). */
export function makeDriveCurve(samples = 1024): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.tanh(2.2 * x) / Math.tanh(2.2);
  }
  return curve;
}
