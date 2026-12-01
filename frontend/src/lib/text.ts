const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Minimal decoder for environments without DOMParser (tests, workers). */
function decodeBasic(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

/**
 * Decodes HTML entities in YouTube titles ("Fun &amp;amp; Energetic").
 * Uses DOMParser (inert document, no script execution) and decodes up to
 * twice because some titles arrive double-escaped.
 */
export function decodeEntities(input: string | null | undefined): string {
  if (!input) return '';
  if (!input.includes('&')) return input;
  if (typeof DOMParser === 'undefined') return decodeBasic(decodeBasic(input));
  let out = input;
  for (let i = 0; i < 2 && out.includes('&'); i++) {
    const doc = new DOMParser().parseFromString(`<!doctype html><body>${out}`, 'text/html');
    const next = doc.body.textContent ?? out;
    if (next === out) break;
    out = next;
  }
  return out;
}

/** True when a "YouTube" link is really a search page (fallback tracks). */
export function isSearchUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /\/results\?|[?&]search_query=|\/search\?q=/.test(url);
}

/** Accepts only http(s) URLs for links and media sources. */
export function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** Extracts a YouTube video id from `video_id` or an embed/watch URL. */
export function youtubeId(videoId?: string | null, embedUrl?: string | null): string | null {
  if (videoId && VIDEO_ID.test(videoId)) return videoId;
  if (!embedUrl) return null;
  const m = embedUrl.match(/(?:embed\/|[?&]v=)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}
