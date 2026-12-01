/**
 * GET /api/og?id=<mix id>  -> 1200x630 PNG Open Graph card (@vercel/og).
 *
 * Mood-accent gradient, mood name and tagline, BPM / key / preset tiles,
 * valence and energy bars, a quote snippet and an equalizer drawn from the
 * mix's tempo and energy. Without an id (or for an unknown one) it renders the
 * generic brand card, so crawlers always get an image.
 */
import { ImageResponse } from '@vercel/og';
import type { ReactElement } from 'react';
import { MIX_ID_MAX_LENGTH, mixSnippet, type MixState } from '../shared/mix.js';
import { BRAND_THEME, MOOD_THEME, PRESET_LABELS, type MoodTheme } from '../shared/moodTheme.js';
import { fnv1a } from '../shared/music.js';
import { getConfig } from './_lib/env.js';
import { methodNotAllowed } from './_lib/http.js';
import { rateLimit } from './_lib/middleware.js';
import { POLICIES } from './_lib/rateLimit.js';
import { getStore } from './_lib/store/index.js';

type Style = Record<string, string | number>;
type Child = ReactElement | string | null | false;

/** Minimal element factory (satori takes React-element-shaped objects; no JSX build step needed). */
function h(type: string, style: Style, ...children: Child[]): ReactElement {
  const kids = children.filter((c): c is ReactElement | string => c !== null && c !== false);
  return { type, key: null, props: { style: { display: 'flex', ...style }, children: kids.length === 1 ? kids[0] : kids } } as unknown as ReactElement;
}

const BG = '#0B0D12';
const SURFACE = '#12151C';
const BORDER = '#2C3240';
const TEXT = '#F3F4F6';
const MUTED = '#B4BAC6';
const SUBTLE = '#8A92A3';

function wordmark(theme: MoodTheme): ReactElement {
  const bars = [10, 22, 34, 16, 26, 10];
  return h(
    'div',
    { alignItems: 'center', gap: 16 },
    h('div', { alignItems: 'center', gap: 5, height: 36 }, ...bars.map((b) => h('div', { width: 6, height: b, borderRadius: 3, background: theme.accent }))),
    h('div', { fontSize: 30, color: TEXT, letterSpacing: -0.5 }, 'Text Mood DJ'),
  );
}

/** Deterministic equalizer: bar heights from the text hash, density and height from energy. */
function equalizer(mix: MixState, theme: MoodTheme): ReactElement {
  const seed = fnv1a(`${mix.text ?? ''}|${mix.analysis.tempo_bpm}|${mix.analysis.key_scale}`);
  const count = 14;
  const energy = mix.analysis.energy;
  const bars = Array.from({ length: count }, (_, i) => {
    const r = ((seed >>> (i % 24)) ^ (i * 2654435761)) >>> 0;
    const base = 0.25 + 0.55 * energy;
    const v = Math.min(1, Math.max(0.12, base * (0.55 + ((r % 1000) / 1000) * 0.9)));
    return Math.round(30 + v * 230);
  });
  return h(
    'div',
    { alignItems: 'flex-end', gap: 10, height: 260 },
    ...bars.map((px) =>
      h('div', {
        width: 18,
        height: px,
        borderRadius: 9,
        backgroundImage: `linear-gradient(180deg, ${theme.text} 0%, ${theme.accent} 55%, ${theme.soft} 100%)`,
      }),
    ),
  );
}

function meter(label: string, value: number, theme: MoodTheme): ReactElement {
  return h(
    'div',
    { flexDirection: 'column', gap: 8, width: 250 },
    h('div', { justifyContent: 'space-between', fontSize: 20, color: MUTED }, h('div', {}, label), h('div', { color: TEXT }, value.toFixed(2))),
    h(
      'div',
      { width: 250, height: 10, borderRadius: 5, background: '#222733' },
      h('div', { width: Math.max(6, Math.round(250 * value)), height: 10, borderRadius: 5, background: theme.accent }),
    ),
  );
}

function tile(label: string, value: string, sub: string): ReactElement {
  return h(
    'div',
    { flexDirection: 'column', gap: 2, padding: '12px 20px', borderRadius: 16, background: SURFACE, border: `1px solid ${BORDER}`, minWidth: 140 },
    h('div', { fontSize: 15, letterSpacing: 2, color: SUBTLE }, label.toUpperCase()),
    h('div', { fontSize: 32, color: TEXT }, value),
    h('div', { fontSize: 16, color: MUTED }, sub),
  );
}

function frame(theme: MoodTheme, ...children: Child[]): ReactElement {
  return h(
    'div',
    {
      width: '100%',
      height: '100%',
      position: 'relative',
      flexDirection: 'column',
      padding: '44px 64px',
      background: BG,
      backgroundImage: `radial-gradient(circle at 15% 0%, ${theme.glow} 0%, ${BG} 62%)`,
      color: TEXT,
      fontFamily: 'Geist, sans-serif',
    },
    h('div', { position: 'absolute', left: 0, top: 0, width: 1200, height: 8, backgroundImage: `linear-gradient(90deg, ${theme.accent}, ${theme.text}, ${theme.soft})` }),
    ...children,
  );
}

export function mixCard(mix: MixState): ReactElement {
  const a = mix.analysis;
  const theme = MOOD_THEME[a.mood];
  const quote = mixSnippet(mix.text, 84);
  const [root, mode] = a.key_scale.split(' ');
  return frame(
    theme,
    h(
      'div',
      { justifyContent: 'space-between', alignItems: 'center' },
      wordmark(theme),
      h('div', { fontSize: 22, color: theme.text, padding: '8px 18px', borderRadius: 999, border: `1px solid ${theme.accent}` }, 'Shared mix'),
    ),
    h(
      'div',
      { flexGrow: 1, justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 18 },
      h(
        'div',
        { flexDirection: 'column', width: 700 },
        h('div', { fontSize: 20, letterSpacing: 3, color: MUTED }, 'MOOD'),
        h('div', { fontSize: 112, lineHeight: 1, letterSpacing: -4, color: theme.text, marginTop: 4 }, theme.label),
        h('div', { fontSize: 26, color: MUTED, marginTop: 10, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 680 }, `${theme.tagline} · ${a.genre_tags.slice(0, 2).join(' · ')}`),
        quote ? h('div', { fontSize: 28, color: TEXT, marginTop: 18, lineHeight: 1.35, maxWidth: 680 }, `“${quote}”`) : null,
        h('div', { gap: 14, marginTop: 24 }, tile('Tempo', String(mix.controls?.bpm ?? a.tempo_bpm), 'BPM'), tile('Key', root, mode), tile('Preset', PRESET_LABELS[a.synth_preset], a.synth_preset)),
      ),
      h('div', { flexDirection: 'column', alignItems: 'flex-end', gap: 26 }, equalizer(mix, theme), h('div', { flexDirection: 'column', gap: 14 }, meter('Valence', a.valence, theme), meter('Energy', a.energy, theme))),
    ),
  );
}

export function brandCard(): ReactElement {
  const theme = BRAND_THEME;
  return frame(
    theme,
    wordmark(theme),
    h(
      'div',
      { flexDirection: 'column', flexGrow: 1, justifyContent: 'center' },
      h('div', { fontSize: 96, lineHeight: 1.05, letterSpacing: -3, color: TEXT, maxWidth: 950 }, 'Turn your mood into music'),
      h('div', { fontSize: 34, color: MUTED, marginTop: 24, maxWidth: 900 }, 'Type how you feel. Get a mood readout, a live synth mix and a matching track.'),
      h('div', { gap: 14, marginTop: 40 }, ...Object.values(MOOD_THEME).map((t) => h('div', { width: 44, height: 44, borderRadius: 22, background: t.accent }))),
    ),
  );
}

const OPTIONS = { width: 1200, height: 630 } as const;

export async function GET(req: Request): Promise<Response> {
  const store = getStore(getConfig());
  const rl = await rateLimit(req, store, POLICIES.read);
  if (rl.blocked) return rl.blocked;

  const id = new URL(req.url).searchParams.get('id')?.trim() ?? '';
  let element = brandCard();
  // [browser Cache-Control, CDN-Cache-Control]
  let cache: [string, string] = ['public, max-age=3600', 'public, max-age=86400'];
  if (id && id.length <= MIX_ID_MAX_LENGTH) {
    const result = await store.getMix(id, { countView: false });
    if (result.status === 'ok') {
      element = mixCard(result.state);
      cache =
        result.storage === 'stateless'
          ? ['public, max-age=86400, immutable', 'public, max-age=31536000, immutable']
          : ['public, max-age=3600', 'public, max-age=604800, stale-while-revalidate=86400'];
    } else {
      cache = ['public, max-age=300', 'public, max-age=300'];
    }
  }
  return new ImageResponse(element, {
    ...OPTIONS,
    headers: { 'cache-control': cache[0], 'cdn-cache-control': cache[1], 'x-content-type-options': 'nosniff' },
  });
}

export function POST(): Response {
  return methodNotAllowed('GET');
}
