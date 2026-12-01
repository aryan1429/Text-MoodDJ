import type { AnalyzeMoodResponse } from '../api';
import type { TrackState } from '../hooks/useMoodDj';
import { MOODS } from './moods';
import { decodeEntities } from './text';

function trackPart(track: TrackState): { said: string; short: string } {
  const title = decodeEntities(track.track?.track_name);
  switch (track.phase) {
    case 'ready':
      return title
        ? { said: `Track ready: ${title}${/[.!?]$/.test(title) ? '' : '.'}`, short: 'track ready' }
        : { said: 'No track found this time.', short: 'no track this time' };
    case 'none':
      return { said: 'No track found this time.', short: 'no track this time' };
    case 'error':
      return { said: "Couldn't reach the track server.", short: 'track server offline' };
    case 'loading':
    case 'waking':
      return { said: 'Finding a track.', short: 'finding a track…' };
    default:
      return { said: '', short: '' };
  }
}

/**
 * Sentence announced by the status live region after a successful analysis.
 * Changes once more when the track arrives, so screen readers hear it too.
 */
export function successMessage(result: AnalyzeMoodResponse, track: TrackState): string {
  const mood = MOODS[result.mood];
  const t = trackPart(track).said;
  return `Mood: ${mood.label}. ${result.tempo_bpm} BPM in ${result.key_scale}.${t ? ` ${t}` : ''}`;
}

/** Short visible confirmation under the CTA (the deck shows the details). */
export function successShort(result: AnalyzeMoodResponse, track: TrackState): string {
  const mood = MOODS[result.mood];
  const t = trackPart(track).short;
  return `${mood.label} · ${result.tempo_bpm} BPM${t ? ` · ${t}` : ''}`;
}
