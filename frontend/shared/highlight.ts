/**
 * Finds where the engine's keywords occur in the user's text so the UI can
 * highlight them (cause and effect). Case-insensitive, whole-word for word
 * keywords ("sad" never lights up inside "sadly" or "crusade"), exact for
 * emoji. Returns sorted, non-overlapping [start, end) ranges.
 */
export type Range = { start: number; end: number; keyword: string };

const WORDISH = /[\p{L}\p{M}\p{N}]/u;

function isBoundary(text: string, index: number): boolean {
  if (index < 0 || index >= text.length) return true;
  return !WORDISH.test(text[index]);
}

export function findKeywordRanges(text: string, keywords: readonly string[]): Range[] {
  const lower = text.toLowerCase();
  // Lowercasing can change string length for a few scripts; indexes would then be wrong.
  if (lower.length !== text.length) return [];
  const found: Range[] = [];
  for (const raw of keywords) {
    const kw = raw.toLowerCase().trim();
    if (!kw) continue;
    const wordStart = WORDISH.test(kw[0]);
    const wordEnd = WORDISH.test(kw[kw.length - 1]);
    let from = 0;
    while (from <= lower.length - kw.length) {
      const i = lower.indexOf(kw, from);
      if (i === -1) break;
      const end = i + kw.length;
      const okStart = !wordStart || isBoundary(text, i - 1);
      const okEnd = !wordEnd || isBoundary(text, end);
      if (okStart && okEnd) found.push({ start: i, end, keyword: kw });
      from = i + 1;
    }
  }
  // Longest first at the same start, then drop overlaps.
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Range[] = [];
  let lastEnd = -1;
  for (const r of found) {
    if (r.start >= lastEnd) {
      out.push(r);
      lastEnd = r.end;
    }
  }
  return out;
}

/** Splits text into plain and highlighted segments for rendering. */
export function segmentText(text: string, ranges: readonly Range[]): { text: string; hit: boolean }[] {
  const out: { text: string; hit: boolean }[] = [];
  let pos = 0;
  for (const r of ranges) {
    if (r.start > pos) out.push({ text: text.slice(pos, r.start), hit: false });
    out.push({ text: text.slice(r.start, r.end), hit: true });
    pos = r.end;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), hit: false });
  return out;
}
