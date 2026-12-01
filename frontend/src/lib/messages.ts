import type { AnalyzeResponse } from '../api';
import { MOODS, normalizeMood } from './moods';
import { decodeEntities } from './text';

/**
 * Sentence announced by the status live region after a successful analysis.
 * Mood and track title only: the backend's confidence number is random, so it
 * is never read out.
 */
export function successMessage(result: AnalyzeResponse): string {
  const mood = MOODS[normalizeMood(result.emotion)];
  const head = `Mood: ${mood.label}.`;
  const title = decodeEntities(result.track?.track_name);
  if (!result.track || !title) return `${head} No track found this time.`;
  return `${head} Track ready: ${title}${/[.!?]$/.test(title) ? '' : '.'}`;
}

/** Short visible confirmation under the CTA (the deck shows the details). */
export function successShort(result: AnalyzeResponse): string {
  const mood = MOODS[normalizeMood(result.emotion)];
  const hasTrack = !!result.track && !!decodeEntities(result.track.track_name);
  return `${mood.label} · ${hasTrack ? 'track ready' : 'no track this time'}`;
}
