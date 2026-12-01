import { useEffect, useState } from 'react';

/** Whole seconds since `since` (epoch ms), ticking once a second. 0 when `since` is null. */
export function useElapsedSeconds(since: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since == null) return;
    // Refresh immediately when a new phase starts, so the counter never shows a stale value
    // from when the component mounted (it used to read "0 s" then jump to "5 s").
    const kick = window.setTimeout(() => setNow(Date.now()), 0);
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearTimeout(kick);
      window.clearInterval(t);
    };
  }, [since]);
  return since == null ? 0 : Math.max(0, Math.floor((now - since) / 1000));
}
