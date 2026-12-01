import type { SynthState } from '../audio/useSynth';
import { PRESET_SOUNDS } from '../audio/presets';
import { toneToCutoff } from '../audio/theory';
import type { SynthPreset } from '../../shared/constants';
import BpmControl from './controls/BpmControl';
import Fader from './controls/Fader';
import Knob from './controls/Knob';
import { PlayIcon, StopIcon } from './Icons';
import Visualizer from './Visualizer';

type Props = {
  synth: SynthState;
  keyScale: string;
  preset: SynthPreset;
  /** The analysed energy (the drive knob's default). */
  energy: number;
  reducedMotion: boolean;
  /** Called before starting so other audio (the YouTube player) can stop. */
  onBeforeStart: () => void;
};

const formatHz = (hz: number) => (hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : `${Math.round(hz)} Hz`);

/**
 * The live mix: a procedural synth generated in the browser from the analysis.
 * Play/stop, a master fader, tone + drive knobs, a BPM nudge and a visualizer.
 */
export default function SynthDeck({ synth, keyScale, preset, energy, reducedMotion, onBeforeStart }: Props) {
  if (!synth.supported) {
    return (
      <div>
        <h3 className="eyebrow">Live mix</h3>
        <p className="mt-3 text-sm text-muted">This browser can't generate audio (Web Audio is unavailable).</p>
      </div>
    );
  }
  const label = synth.playing ? 'Stop mix' : synth.starting ? 'Starting…' : 'Play mix';
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="eyebrow">Live mix</h3>
        <p className="meta">Generated in your browser from the numbers above</p>
      </div>

      <div className="mt-3 grid gap-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
        <button
          type="button"
          className="deck-play"
          aria-label={label}
          aria-describedby="mix-meta"
          aria-disabled={synth.starting || undefined}
          onClick={() => {
            if (synth.starting) return;
            if (!synth.playing) onBeforeStart();
            synth.toggle();
          }}
          data-playing={synth.playing || undefined}
        >
          <span className="deck-play-disc" aria-hidden="true">
            {synth.playing ? <StopIcon size={22} /> : <PlayIcon size={24} className="ml-0.5" />}
          </span>
          <span className="flex flex-col items-start text-left">
            <span className="font-semibold text-fg">{label}</span>
            <span id="mix-meta" className="metric text-xs text-muted">
              {keyScale} · {PRESET_SOUNDS[preset].label}
            </span>
          </span>
        </button>
        <Visualizer getAnalyser={synth.getAnalyser} playing={synth.playing} reducedMotion={reducedMotion} />
      </div>
      {synth.failed && (
        <p className="mt-2 text-sm text-danger">Couldn't start audio. Check that the tab isn't muted, then try again.</p>
      )}

      <div className="mt-5 grid grid-cols-2 items-start gap-x-4 gap-y-5 sm:grid-cols-[minmax(0,1.4fr)_auto_auto_minmax(0,1fr)]">
        <div className="col-span-2 sm:col-span-1">
          <Fader
            id="mix-volume"
            label="Volume"
            value={synth.volume}
            onChange={synth.setVolume}
            valueText={`${Math.round(synth.volume * 100)}%`}
          />
        </div>
        <Knob
          id="mix-tone"
          label="Tone"
          value={synth.tone}
          onChange={synth.setTone}
          valueText={formatHz(toneToCutoff(synth.tone))}
          hint="Low-pass filter cutoff. Up or right opens it, down or left closes it."
          defaultValue={0.72}
        />
        <Knob
          id="mix-drive"
          label="Drive"
          value={synth.drive}
          onChange={synth.setDrive}
          valueText={`Energy ${synth.drive.toFixed(2)}`}
          hint={`Rhythm density, arpeggio speed and saturation. The text's energy was ${energy.toFixed(2)}; double-click resets it.`}
          defaultValue={energy}
        />
        <div className="col-span-2 sm:col-span-1">
          <BpmControl bpm={synth.bpm} baseBpm={synth.baseBpm} onChange={synth.setBpm} />
        </div>
      </div>
    </div>
  );
}
