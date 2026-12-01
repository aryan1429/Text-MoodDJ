import { normalizeMood, type MoodKey } from '../../shared/constants';

/** One analysed text, stored on this device only. */
export type HistoryItem = {
  id: string;
  text: string;
  emotion: MoodKey;
  /** ISO timestamp (UTC, with Z). */
  created_at: string;
};

const KEY = 'tmd.history.v1';
export const HISTORY_MAX = 10;

function isItem(v: unknown): v is HistoryItem {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o.id === 'string' && typeof o.text === 'string' && typeof o.emotion === 'string' && typeof o.created_at === 'string';
}

/** Reads the local history. Storage can be blocked (private mode), so failures return []. */
export function loadHistory(): HistoryItem[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isItem)
      .slice(0, HISTORY_MAX)
      .map((it) => ({ ...it, emotion: normalizeMood(it.emotion) }));
  } catch {
    return [];
  }
}

function save(items: HistoryItem[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // Storage full or blocked: history just won't persist across reloads.
  }
}

let counter = 0;
const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${++counter}`;

/** Adds a run to the top; re-running the same text moves it up instead of duplicating it. */
export function addHistory(items: HistoryItem[], text: string, emotion: MoodKey, at = new Date()): HistoryItem[] {
  const next = [
    { id: newId(), text, emotion, created_at: at.toISOString() },
    ...items.filter((it) => it.text.trim() !== text.trim()),
  ].slice(0, HISTORY_MAX);
  save(next);
  return next;
}
