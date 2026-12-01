import { describe, expect, it } from 'vitest';
import { SYNTH_PRESETS } from '../shared/constants';
import { PRESET_SOUNDS } from '../src/audio/presets';
import {
  arpNotes,
  chordAt,
  degreeToMidi,
  drumPattern,
  faderToGain,
  makeDriveCurve,
  midiToHz,
  parseKeyScale,
  toneToCutoff,
  triad,
} from '../src/audio/theory';

describe('parseKeyScale', () => {
  it('parses roots with sharps and flats', () => {
    expect(parseKeyScale('A minor')).toEqual({ root: 9, mode: 'minor' });
    expect(parseKeyScale('F# major')).toEqual({ root: 6, mode: 'major' });
    expect(parseKeyScale('Bb minor')).toEqual({ root: 10, mode: 'minor' });
  });
  it('falls back to C major', () => expect(parseKeyScale('H lydian')).toEqual({ root: 0, mode: 'major' }));
});

describe('scales and chords', () => {
  const aMinor = parseKeyScale('A minor');
  const cMajor = parseKeyScale('C major');
  it('maps scale degrees across octaves', () => {
    expect(degreeToMidi(cMajor, 0)).toBe(48);
    expect(degreeToMidi(cMajor, 7)).toBe(60);
    expect(degreeToMidi(cMajor, -1)).toBe(47);
    expect(degreeToMidi(aMinor, 2)).toBe(48 + 9 + 3);
  });
  it('builds diatonic triads (minor i is minor, major I is major)', () => {
    const [r, third, fifth] = triad(aMinor, 0);
    expect([third - r, fifth - r]).toEqual([3, 7]);
    const [r2, t2, f2] = triad(cMajor, 0);
    expect([t2 - r2, f2 - r2]).toEqual([4, 7]);
  });
  it('loops a 4-chord progression (I V vi IV in major)', () => {
    const roots = [0, 1, 2, 3, 4].map((i) => chordAt(cMajor, i)[0] - 48);
    expect(roots).toEqual([0, 7, 9, 5, 0]);
  });
  it('keeps every note in the scale', () => {
    const scale = new Set([0, 2, 3, 5, 7, 8, 10].map((x) => (x + 9) % 12));
    for (let i = 0; i < 8; i++) for (const n of chordAt(aMinor, i)) expect(scale.has(n % 12)).toBe(true);
  });
  it('arpeggiates up and back down without repeating the peak', () => {
    expect(arpNotes([60, 64, 67], 1)).toEqual([60, 64, 67, 72, 67, 64]);
    expect(arpNotes([60, 64, 67], 2)).toHaveLength(7 + 5);
  });
  it('converts MIDI to Hz', () => {
    expect(midiToHz(69)).toBeCloseTo(440);
    expect(midiToHz(81)).toBeCloseTo(880);
  });
});

describe('drumPattern', () => {
  it('gets denser with energy', () => {
    const density = (e: number) => {
      const p = drumPattern(e);
      return p.kick.filter(Boolean).length + p.hat.filter((v) => v > 0).length + 16 / p.arpEvery;
    };
    const levels = [0, 0.3, 0.6, 0.95].map(density);
    expect([...levels].sort((a, b) => a - b)).toEqual(levels);
    expect(levels[3]).toBeGreaterThan(levels[0]);
  });
  it('always has 16 steps and a downbeat kick', () => {
    for (const e of [0, 0.4, 0.7, 1]) {
      const p = drumPattern(e);
      expect(p.kick).toHaveLength(16);
      expect(p.hat).toHaveLength(16);
      expect(p.kick[0]).toBe(true);
    }
  });
});

describe('control curves', () => {
  it('tone maps to an increasing cutoff in range', () => {
    expect(toneToCutoff(0)).toBeCloseTo(180);
    expect(toneToCutoff(1)).toBeCloseTo(16000);
    expect(toneToCutoff(0.5)).toBeGreaterThan(toneToCutoff(0.4));
    expect(toneToCutoff(2)).toBeCloseTo(16000);
  });
  it('fader uses a squared taper clamped to 0..1', () => {
    expect(faderToGain(0.5)).toBeCloseTo(0.25);
    expect(faderToGain(-1)).toBe(0);
    expect(faderToGain(3)).toBe(1);
  });
  it('drive curve is odd-symmetric and bounded', () => {
    const c = makeDriveCurve(101);
    expect(c[0]).toBeCloseTo(-1);
    expect(c[100]).toBeCloseTo(1);
    expect(c[50]).toBeCloseTo(0);
  });
});

describe('presets', () => {
  it('defines a sound for every synth preset with sane gains', () => {
    for (const p of SYNTH_PRESETS) {
      const s = PRESET_SOUNDS[p];
      expect(s).toBeDefined();
      expect(s.padGain * 6 + s.arpGain + s.bassGain).toBeLessThan(1);
      expect(s.reverbWet).toBeLessThanOrEqual(0.5);
    }
  });
});
