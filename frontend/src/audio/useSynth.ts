import { useCallback, useEffect, useRef, useState } from 'react';
import { TEMPO_MAX, TEMPO_MIN, type SynthPreset } from '../../shared/constants';
import type { MixControls } from '../../shared/mix';
import { MoodSynth } from './engine';

/** The parts of an analysis the synth plays from. */
export type SynthSource = {
  tempo_bpm: number;
  key_scale: string;
  synth_preset: SynthPreset;
  valence: number;
  energy: number;
};

export type SynthState = ReturnType<typeof useSynth>;

const clampBpm = (v: number) => Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, Math.round(v)));

/**
 * Binds the procedural synth to React. The engine is created lazily on the
 * first Play (a user gesture, as autoplay rules require) and closed on unmount.
 * A new analysis morphs a playing mix in place: tempo, key and preset follow
 * it, the drive knob resets to the new energy and any BPM nudge is cleared.
 * Volume and tone are the listener's and persist. A shared mix passes
 * `initial` controls, which replace those defaults for that result (tempo,
 * drive and tone exactly as the sharer left them).
 */
export function useSynth(source: SynthSource | null, sourceId: number, initial: MixControls | null = null) {
  const engineRef = useRef<MoodSynth | null>(null);
  const [playing, setPlaying] = useState(false);
  const [starting, setStarting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [volume, setVolume] = useState(0.75);
  const [tone, setTone] = useState(0.72);
  const [drive, setDrive] = useState(initial?.drive ?? source?.energy ?? 0.5);
  const [bpmOffset, setBpmOffset] = useState(initial && source ? clampBpm(initial.bpm) - source.tempo_bpm : 0);
  const [seenId, setSeenId] = useState(sourceId);
  const supported = MoodSynth.isSupported();

  // Reset per-analysis controls when a new analysis arrives (state adjusted during render).
  if (sourceId !== seenId) {
    setSeenId(sourceId);
    setDrive(initial?.drive ?? source?.energy ?? 0.5);
    setBpmOffset(initial && source ? clampBpm(initial.bpm) - source.tempo_bpm : 0);
    if (initial) setTone(initial.tone);
  }

  const baseBpm = source?.tempo_bpm ?? 100;
  const bpm = clampBpm(baseBpm + bpmOffset);

  useEffect(() => {
    if (!source) return;
    engineRef.current?.update({
      bpm,
      keyScale: source.key_scale,
      preset: source.synth_preset,
      valence: source.valence,
    });
  }, [bpm, source]);

  useEffect(() => {
    engineRef.current?.setControls({ volume, tone, drive });
  }, [volume, tone, drive]);

  const stop = useCallback(() => {
    const e = engineRef.current;
    setPlaying(false);
    if (e) void e.stop();
  }, []);

  const start = useCallback(async () => {
    if (!source || !supported || engineRef.current?.playing) return;
    setStarting(true);
    setFailed(false);
    try {
      if (!engineRef.current) {
        engineRef.current = new MoodSynth(
          { bpm, keyScale: source.key_scale, preset: source.synth_preset, valence: source.valence },
          { volume, tone, drive },
        );
      } else {
        engineRef.current.update({ bpm, keyScale: source.key_scale, preset: source.synth_preset, valence: source.valence });
        engineRef.current.setControls({ volume, tone, drive });
      }
      await engineRef.current.start();
      setPlaying(true);
    } catch {
      setFailed(true);
      setPlaying(false);
    } finally {
      setStarting(false);
    }
  }, [source, supported, bpm, volume, tone, drive]);

  const toggle = useCallback(() => {
    if (engineRef.current?.playing) stop();
    else void start();
  }, [start, stop]);

  const setBpm = useCallback((next: number) => setBpmOffset(clampBpm(next) - baseBpm), [baseBpm]);

  const getAnalyser = useCallback(() => engineRef.current?.analyser ?? null, []);

  useEffect(
    () => () => {
      void engineRef.current?.stop();
      engineRef.current = null;
    },
    [],
  );

  /** The controls as a share would capture them. */
  const controls: MixControls = { bpm, drive, tone };

  return {
    supported,
    controls,
    playing,
    starting,
    failed,
    start,
    stop,
    toggle,
    volume,
    setVolume,
    tone,
    setTone,
    drive,
    setDrive,
    bpm,
    baseBpm,
    setBpm,
    getAnalyser,
  };
}
