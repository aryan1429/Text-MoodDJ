/**
 * Procedural mood synth on the Web Audio API.
 *
 * Graph (built on start(), torn down on stop()):
 *
 *   pad voices -> padBus -> padFilter (LFO on cutoff) -+
 *   arp notes  -> arpBus ------------------------------+-> mixIn -> toneFilter -> driveIn -> shaper -> driveOut -+-> master -> limiter -> analyser -> out
 *   bass       -> arpBus                               |                       \-> reverbSend -> convolver ------+
 *   kick / hat -> drumBus -----------------------------+
 *
 * Timing uses the "two clocks" pattern: a 25 ms tick (from a Worker, so it
 * keeps running in background tabs) schedules notes ~120 ms ahead on the audio
 * clock. Per-frame work is zero: notes allocate short-lived nodes only when
 * they are scheduled, and the noise buffer, drive curve and impulse response
 * are built once per start (the impulse again only when the preset changes).
 */
import type { SynthPreset } from '../../shared/constants';
import { PRESET_SOUNDS, type PresetSound } from './presets';
import {
  arpNotes,
  chordAt,
  drumPattern,
  faderToGain,
  makeDriveCurve,
  midiToHz,
  parseKeyScale,
  toneToCutoff,
  type DrumPattern,
  type KeyScale,
} from './theory';

export type SynthParams = {
  bpm: number;
  keyScale: string;
  preset: SynthPreset;
  valence: number;
};

export type SynthControls = {
  /** Fader 0..1 (perceptual taper applied). */
  volume: number;
  /** Tone knob 0..1 -> master low-pass cutoff. */
  tone: number;
  /** Drive/energy knob 0..1: rhythm density, arp rate and saturation. */
  drive: number;
};

type Graph = {
  ctx: AudioContext;
  master: GainNode;
  analyser: AnalyserNode;
  padBus: GainNode;
  padFilter: BiquadFilterNode;
  lfo: OscillatorNode;
  lfoGain: GainNode;
  arpBus: GainNode;
  drumBus: GainNode;
  hatFilter: BiquadFilterNode;
  toneFilter: BiquadFilterNode;
  driveIn: GainNode;
  driveOut: GainNode;
  reverbSend: GainNode;
  convolver: ConvolverNode;
  noise: AudioBuffer;
};

const LOOKAHEAD_S = 0.12;
const TICK_MS = 25;
const STEPS_PER_BAR = 16;
/** Chord changes every 2 bars. */
const STEPS_PER_CHORD = STEPS_PER_BAR * 2;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Stereo impulse response: decaying noise with a slightly darker tail. */
export function makeImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * seconds));
  const buf = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const white = Math.random() * 2 - 1;
      lp += (white - lp) * (0.9 - 0.6 * t); // one-pole low-pass that closes over time
      data[i] = lp * (1 - t) ** 2.6;
    }
  }
  return buf;
}

function makeTicker(onTick: () => void): () => void {
  if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    try {
      const src = `let id=setInterval(()=>postMessage(0),${TICK_MS});onmessage=()=>{clearInterval(id)}`;
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      const worker = new Worker(url);
      worker.onmessage = onTick;
      return () => {
        worker.postMessage('stop');
        worker.terminate();
        URL.revokeObjectURL(url);
      };
    } catch {
      // CSP or sandbox may block blob workers; fall back to a timer.
    }
  }
  const id = window.setInterval(onTick, TICK_MS);
  return () => window.clearInterval(id);
}

export class MoodSynth {
  private g: Graph | null = null;
  private stopTicker: (() => void) | null = null;
  private params: SynthParams;
  private controls: SynthControls;
  private sound: PresetSound;
  private key: KeyScale;
  private pattern: DrumPattern;
  private nextTime = 0;
  private step = 0;
  private chordIndex = 0;
  private arp: number[] = [];
  private arpPos = 0;
  private padVoices: { oscs: OscillatorNode[]; gain: GainNode }[] = [];
  private closing: Promise<void> | null = null;

  constructor(params: SynthParams, controls: SynthControls) {
    this.params = { ...params };
    this.controls = { ...controls };
    this.sound = PRESET_SOUNDS[params.preset];
    this.key = parseKeyScale(params.keyScale);
    this.pattern = drumPattern(controls.drive);
  }

  static isSupported(): boolean {
    return typeof window !== 'undefined' && ('AudioContext' in window || 'webkitAudioContext' in window);
  }

  get playing(): boolean {
    return this.g !== null;
  }

  get analyser(): AnalyserNode | null {
    return this.g?.analyser ?? null;
  }

  /** Must be called from a user gesture (autoplay policy). */
  async start(): Promise<void> {
    if (this.g) return;
    if (this.closing) await this.closing;
    const Ctor: typeof AudioContext =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctor({ latencyHint: 'interactive' });
    if (ctx.state === 'suspended') await ctx.resume();
    this.g = this.build(ctx);
    this.applyControls(true);
    this.applySound(true);

    this.step = 0;
    this.arpPos = 0;
    this.chordIndex = 0;
    this.nextTime = ctx.currentTime + 0.06;
    this.stopTicker = makeTicker(() => this.schedule());
    this.schedule();
  }

  /** Fades out, then releases the AudioContext. Safe to call repeatedly. */
  async stop(): Promise<void> {
    const g = this.g;
    if (!g) return this.closing ?? undefined;
    this.g = null;
    this.stopTicker?.();
    this.stopTicker = null;
    this.padVoices = [];
    const now = g.ctx.currentTime;
    g.master.gain.cancelScheduledValues(now);
    g.master.gain.setTargetAtTime(0, now, 0.06);
    this.closing = new Promise<void>((resolve) => {
      window.setTimeout(() => {
        g.ctx
          .close()
          .catch(() => undefined)
          .finally(() => {
            this.closing = null;
            resolve();
          });
      }, 300);
    });
    return this.closing;
  }

  update(params: Partial<SynthParams>): void {
    const prevPreset = this.params.preset;
    const prevKey = this.params.keyScale;
    this.params = { ...this.params, ...params };
    if (this.params.keyScale !== prevKey) this.key = parseKeyScale(this.params.keyScale);
    if (this.params.preset !== prevPreset) {
      this.sound = PRESET_SOUNDS[this.params.preset];
      this.applySound(true);
    } else {
      this.applySound(false);
    }
  }

  setControls(controls: Partial<SynthControls>): void {
    const prevDrive = this.controls.drive;
    this.controls = { ...this.controls, ...controls };
    if (this.controls.drive !== prevDrive) this.pattern = drumPattern(this.controls.drive);
    this.applyControls(false);
  }

  /* ------------------------------------------------------------ building */

  private build(ctx: AudioContext): Graph {
    const gain = (v: number) => {
      const n = ctx.createGain();
      n.gain.value = v;
      return n;
    };
    const master = gain(0);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.82;

    const padBus = gain(1);
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.Q.value = 0.8;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    const lfoGain = gain(0);
    const arpBus = gain(1);
    const drumBus = gain(1);
    const hatFilter = ctx.createBiquadFilter();
    hatFilter.type = 'highpass';
    hatFilter.frequency.value = 7000;
    const mixIn = gain(1);
    const toneFilter = ctx.createBiquadFilter();
    toneFilter.type = 'lowpass';
    toneFilter.Q.value = 0.9;
    const driveIn = gain(1);
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDriveCurve();
    shaper.oversample = '2x';
    const driveOut = gain(1);
    const reverbSend = gain(0.3);
    const convolver = ctx.createConvolver();

    lfo.connect(lfoGain).connect(padFilter.frequency);
    lfo.start();
    padBus.connect(padFilter).connect(mixIn);
    arpBus.connect(mixIn);
    hatFilter.connect(drumBus);
    drumBus.connect(mixIn);
    mixIn.connect(toneFilter);
    toneFilter.connect(driveIn).connect(shaper).connect(driveOut).connect(master);
    toneFilter.connect(reverbSend).connect(convolver).connect(master);
    master.connect(limiter).connect(analyser).connect(ctx.destination);

    const noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    return {
      ctx, master, analyser, padBus, padFilter, lfo, lfoGain, arpBus, drumBus, hatFilter,
      toneFilter, driveIn, driveOut, reverbSend, convolver, noise,
    };
  }

  private applySound(rebuildImpulse: boolean) {
    const g = this.g;
    if (!g) return;
    const s = this.sound;
    const t = g.ctx.currentTime;
    const brightness = 0.7 + 0.6 * clamp01(this.params.valence);
    g.padFilter.frequency.setTargetAtTime(s.padCutoff * brightness, t, 0.4);
    g.lfo.frequency.setTargetAtTime(s.lfoRate, t, 0.4);
    g.lfoGain.gain.setTargetAtTime(s.lfoDepth, t, 0.4);
    g.reverbSend.gain.setTargetAtTime(s.reverbWet, t, 0.4);
    g.drumBus.gain.setTargetAtTime(s.drumGain, t, 0.2);
    if (rebuildImpulse) g.convolver.buffer = makeImpulse(g.ctx, s.reverbSeconds);
  }

  private applyControls(immediate: boolean) {
    const g = this.g;
    if (!g) return;
    const t = g.ctx.currentTime;
    const tc = immediate ? 0.08 : 0.03;
    g.master.gain.setTargetAtTime(faderToGain(this.controls.volume) * 0.9, t, tc);
    g.toneFilter.frequency.setTargetAtTime(toneToCutoff(this.controls.tone), t, tc);
    const d = clamp01(this.controls.drive);
    g.driveIn.gain.setTargetAtTime(1 + d * 2.5, t, tc);
    g.driveOut.gain.setTargetAtTime(1 / (1 + d * 1.4), t, tc);
  }

  /* ---------------------------------------------------------- scheduling */

  private schedule() {
    const g = this.g;
    if (!g) return;
    const horizon = g.ctx.currentTime + LOOKAHEAD_S;
    // After a long stall (e.g. a frozen tab) skip ahead instead of bursting notes.
    if (this.nextTime < g.ctx.currentTime - 0.25) this.nextTime = g.ctx.currentTime + 0.02;
    while (this.nextTime < horizon) {
      this.scheduleStep(g, this.step, this.nextTime);
      this.nextTime += 60 / Math.min(180, Math.max(60, this.params.bpm)) / 4;
      this.step++;
    }
  }

  private scheduleStep(g: Graph, step: number, t: number) {
    const s = step % STEPS_PER_BAR;
    const stepDur = 60 / this.params.bpm / 4;

    if (step % STEPS_PER_CHORD === 0) {
      const chord = chordAt(this.key, this.chordIndex++, this.sound.padBase);
      this.arp = arpNotes(chord.map((n) => n + 12), this.sound.arpOctaves);
      this.arpPos = 0;
      const dur = stepDur * STEPS_PER_CHORD;
      this.playPad(g, chord, t, dur);
      this.playBass(g, chord[0] - 12, t, dur);
    }
    if (this.pattern.kick[s]) this.playKick(g, t);
    const hat = this.pattern.hat[s];
    if (hat > 0) this.playHat(g, t, hat);
    if (s % this.pattern.arpEvery === 0 && this.arp.length) {
      const note = this.arp[this.arpPos++ % this.arp.length];
      this.playArp(g, note, t, Math.min(this.sound.arpDecay, stepDur * this.pattern.arpEvery * 2.5));
    }
  }

  private playPad(g: Graph, chord: readonly number[], t: number, dur: number) {
    const { ctx } = g;
    const s = this.sound;
    // Release the previous chord as the new one swells in.
    for (const v of this.padVoices) {
      v.gain.gain.cancelScheduledValues(t);
      v.gain.gain.setTargetAtTime(0, t, 0.5);
      for (const o of v.oscs) o.stop(t + 3);
    }
    this.padVoices = [];
    for (const note of chord) {
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(s.padGain, t + s.padAttack);
      gain.connect(g.padBus);
      const oscs: OscillatorNode[] = [];
      for (const detune of [-s.padDetune, s.padDetune]) {
        const o = ctx.createOscillator();
        o.type = s.padWave;
        o.frequency.value = midiToHz(note);
        o.detune.value = detune;
        o.connect(gain);
        o.start(t);
        o.stop(t + dur + 4);
        oscs.push(o);
      }
      this.padVoices.push({ oscs, gain });
    }
  }

  private playBass(g: Graph, note: number, t: number, dur: number) {
    const { ctx } = g;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = midiToHz(note);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(this.sound.bassGain, t + 0.08);
    gain.gain.setTargetAtTime(this.sound.bassGain * 0.6, t + 0.3, 0.6);
    gain.gain.setTargetAtTime(0, t + dur - 0.15, 0.08);
    o.connect(gain).connect(g.arpBus);
    o.start(t);
    o.stop(t + dur + 0.5);
  }

  private playArp(g: Graph, note: number, t: number, decay: number) {
    const { ctx } = g;
    const o = ctx.createOscillator();
    o.type = this.sound.arpWave;
    o.frequency.value = midiToHz(note);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(this.sound.arpGain, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.05, decay));
    o.connect(gain).connect(g.arpBus);
    o.start(t);
    o.stop(t + decay + 0.05);
  }

  private playKick(g: Graph, t: number) {
    const { ctx } = g;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.13);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.75, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    o.connect(gain).connect(g.drumBus);
    o.start(t);
    o.stop(t + 0.42);
  }

  private playHat(g: Graph, t: number, velocity: number) {
    const { ctx } = g;
    const src = ctx.createBufferSource();
    src.buffer = g.noise;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.16 * velocity, t + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05 + velocity * 0.03);
    src.connect(gain).connect(g.hatFilter);
    src.start(t, Math.random() * 0.4);
    src.stop(t + 0.12);
  }
}
