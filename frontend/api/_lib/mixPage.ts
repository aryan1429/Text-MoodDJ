/**
 * Server-side head for /mix/:id: the built index.html with a per-mix title,
 * description, canonical URL and Open Graph / Twitter tags (og:image points
 * at /api/og?id=...), plus the mix itself as inert JSON so the SPA hydrates
 * without a second request. Every interpolated value is escaped.
 */
import { MIX_ID_MAX_LENGTH, mixSnippet, type MixState, type MixStorage } from '../../shared/mix.js';
import { MOOD_THEME, PRESET_LABELS } from '../../shared/moodTheme.js';

export const MIX_DATA_ELEMENT_ID = 'tmd-mix';

/** Escapes text for HTML text and double-quoted attribute contexts. */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"'`]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' })[c]!);
}

const LINE_SEPARATOR = new RegExp(String.fromCharCode(0x2028), 'g');
const PARAGRAPH_SEPARATOR = new RegExp(String.fromCharCode(0x2029), 'g');

/** JSON safe to embed in a <script type="application/json"> (no "</script>", no HTML comment openers, no U+2028/9). */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(LINE_SEPARATOR, '\\u2028')
    .replace(PARAGRAPH_SEPARATOR, '\\u2029');
}

export type MixMeta = { title: string; description: string; imageAlt: string; themeColor: string };

export function mixMeta(mix: MixState): MixMeta {
  const a = mix.analysis;
  const mood = MOOD_THEME[a.mood];
  const quote = mixSnippet(mix.text, 90);
  const title = quote ? `${mood.label} mix: “${quote}” · Text Mood DJ` : `${mood.label} mix · Text Mood DJ`;
  // The tempo the sharer was listening at (a nudged BPM), which is what the link plays.
  const bpm = mix.controls?.bpm ?? a.tempo_bpm;
  const music = `${bpm} BPM in ${a.key_scale}, ${PRESET_LABELS[a.synth_preset].toLowerCase()} preset`;
  // Legacy titles often already end in " - Artist"; don't say the artist twice.
  const t = mix.track;
  const byArtist = t?.artist && !t.track_name.toLowerCase().includes(t.artist.toLowerCase()) ? ` by ${t.artist}` : '';
  const track = t ? ` Track: ${t.track_name}${byArtist}.` : '';
  const description = `${mood.label} (${mood.tagline.toLowerCase()}): ${music}. ${a.genre_tags.join(', ')}.${track} Open it to play the live mix or remix it.`;
  return {
    title,
    description: mixSnippet(description, 280),
    imageAlt: `${mood.label} mood card: ${bpm} BPM, ${a.key_scale}, ${PRESET_LABELS[a.synth_preset]}`,
    themeColor: mood.glow,
  };
}

/** Matches the tags the template ships with, so they are replaced instead of duplicated. */
const REPLACED_TAGS = [
  /<title>[\s\S]*?<\/title>\s*/i,
  /<meta\s+name="description"[\s\S]*?>\s*/gi,
  /<meta\s+name="theme-color"[\s\S]*?>\s*/gi,
  /<meta\s+property="og:[^"]*"[\s\S]*?>\s*/gi,
  /<meta\s+name="twitter:[^"]*"[\s\S]*?>\s*/gi,
  /<link\s+rel="canonical"[\s\S]*?>\s*/gi,
];

export type MixPagePayload = { id: string; mix: MixState; views: number | null; storage: MixStorage };

export function renderMixHtml(template: string, payload: MixPagePayload, origin: string): string {
  const { id, mix } = payload;
  if (id.length > MIX_ID_MAX_LENGTH) throw new Error('id too long');
  const meta = mixMeta(mix);
  const pageUrl = `${origin}/mix/${encodeURIComponent(id)}`;
  const imageUrl = `${origin}/api/og?id=${encodeURIComponent(id)}`;
  const e = escapeHtml;
  const head = [
    `<title>${e(meta.title)}</title>`,
    `<meta name="description" content="${e(meta.description)}" />`,
    `<meta name="theme-color" content="${e(meta.themeColor)}" />`,
    `<meta name="robots" content="noindex" />`,
    `<link rel="canonical" href="${e(pageUrl)}" />`,
    `<meta property="og:type" content="music.song" />`,
    `<meta property="og:site_name" content="Text Mood DJ" />`,
    `<meta property="og:title" content="${e(meta.title)}" />`,
    `<meta property="og:description" content="${e(meta.description)}" />`,
    `<meta property="og:url" content="${e(pageUrl)}" />`,
    `<meta property="og:image" content="${e(imageUrl)}" />`,
    `<meta property="og:image:type" content="image/png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${e(meta.imageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${e(meta.title)}" />`,
    `<meta name="twitter:description" content="${e(meta.description)}" />`,
    `<meta name="twitter:image" content="${e(imageUrl)}" />`,
    `<meta name="twitter:image:alt" content="${e(meta.imageAlt)}" />`,
    `<script type="application/json" id="${MIX_DATA_ELEMENT_ID}">${jsonForScript(payload)}</script>`,
  ].join('\n    ');

  let html = template;
  for (const re of REPLACED_TAGS) html = html.replace(re, '');
  // First paint already in the mood's colours (the SPA sets the same attribute).
  // Function replacers: user text may contain "$&"-style replacement patterns.
  html = html
    .replace(/(<html\b[^>]*?)\sdata-mood="[^"]*"/i, (_m, open: string) => open)
    .replace(/<html\b/i, () => `<html data-mood="${e(mix.analysis.mood)}"`);
  if (!/<\/head>/i.test(html)) throw new Error('Template has no </head>');
  return html.replace(/<\/head>/i, () => `    ${head}\n  </head>`);
}

export const MIX_ERROR_ELEMENT_ID = 'tmd-mix-error';

/**
 * The app shell for a mix that cannot be shown (400 / 404): the server's
 * reason is embedded as inert JSON so the SPA shows it without asking again.
 */
export function renderMixErrorHtml(template: string, id: string, status: number, detail: string): string {
  const payload = { id: id.slice(0, MIX_ID_MAX_LENGTH), status, detail };
  const head = [
    `<meta name="robots" content="noindex" />`,
    `<script type="application/json" id="${MIX_ERROR_ELEMENT_ID}">${jsonForScript(payload)}</script>`,
  ].join('\n    ');
  if (!/<\/head>/i.test(template)) return template;
  return template.replace(/<\/head>/i, () => `    ${head}\n  </head>`);
}
