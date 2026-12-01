/**
 * The server stores `datetime.utcnow().isoformat()` with no offset, which
 * `new Date()` would read as local time. Treat offset-less values as UTC.
 */
export function parseServerTime(s: string): Date {
  const hasZone = /[zZ]$|[+-]\d\d:?\d\d$/.test(s);
  return new Date(hasZone ? s : `${s}Z`);
}

const rtf =
  typeof Intl !== 'undefined' && 'RelativeTimeFormat' in Intl
    ? new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
    : null;

export function formatRelative(date: Date, now: number = Date.now()): string {
  const t = date.getTime();
  if (Number.isNaN(t)) return '';
  // Clamp to the past: a server clock a little ahead of the device must not
  // produce "in 1 minute" for something that just happened.
  const diffSec = Math.min(0, Math.round((t - now) / 1000));
  const abs = Math.abs(diffSec);
  if (abs < 45) return 'just now';
  if (!rtf) return formatAbsolute(date);
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86_400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  if (abs < 7 * 86_400) return rtf.format(Math.round(diffSec / 86_400), 'day');
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function formatAbsolute(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
