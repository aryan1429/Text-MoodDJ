/**
 * Shareable mixes: the exact state of one result (mood reading, synth
 * controls, track) that a /mix/:id link restores. Shared by the API
 * (validation, storage, the stateless id codec) and the web app (hydration,
 * recent mixes, JSON export). No DOM or Node-only APIs here.
 *
 * A mix id is either
 *  - a stored id: 8 URL-safe characters (nanoid alphabet), a document in Mongo, or
 *  - a stateless id: "1" (codec version) + base64url(deflate-raw(JSON(compact tuple))).
 *    It carries the whole state, so it works without any database.
 */
import { z } from 'zod';
import { ENGINES, MOOD_KEYS, SYNTH_PRESETS, TEMPO_MAX, TEMPO_MIN, TEXT_MAX } from './constants.js';
import { round2 } from './music.js';
import { EngineSchema, MoodAnalysisSchema, type Track } from './schema.js';

export const MIX_STATE_VERSION = 1;
/** First character of a stateless id; bump when the compact layout changes. */
export const MIX_CODEC_VERSION = '1';

export const STORED_MIX_ID_RE = /^[A-Za-z0-9_-]{8}$/;
/** Generous upper bound (a 2,000-character text compresses to well under 3,000 id characters). */
export const MIX_ID_MAX_LENGTH = 6_000;
export const STATELESS_MIX_ID_RE = new RegExp(`^${MIX_CODEC_VERSION}[A-Za-z0-9_-]{16,${MIX_ID_MAX_LENGTH - 1}}$`);

export type MixIdKind = 'stored' | 'stateless';

/** Classifies an id by shape only (no decoding). */
export function mixIdKind(id: string): MixIdKind | null {
  if (STORED_MIX_ID_RE.test(id)) return 'stored';
  if (STATELESS_MIX_ID_RE.test(id)) return 'stateless';
  return null;
}

export const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * A track as kept in a mix: only the title, artist and YouTube video id. Every
 * URL is rebuilt from the id (see expandMixTrack), so a hand-made link can
 * never point the player or a link at another site.
 */
export const MixTrackSchema = z.object({
  track_name: z.string().trim().min(1).max(300),
  artist: z.string().trim().max(200),
  video_id: z.string().regex(VIDEO_ID_RE).nullable(),
});
export type MixTrack = z.infer<typeof MixTrackSchema>;

/** Synth controls the listener had set when sharing (tempo after any nudge). */
export const MixControlsSchema = z.object({
  bpm: z.number().int().min(TEMPO_MIN).max(TEMPO_MAX),
  drive: z.number().min(0).max(1),
  tone: z.number().min(0).max(1),
});
export type MixControls = z.infer<typeof MixControlsSchema>;

export const MixAnalysisSchema = MoodAnalysisSchema.extend({
  engine: EngineSchema,
  model: z.string().trim().min(1).max(80).optional(),
});
export type MixAnalysis = z.infer<typeof MixAnalysisSchema>;

export const MixStateSchema = z.object({
  v: z.literal(MIX_STATE_VERSION),
  /** The analysed text, or null when the sharer left their words out. */
  text: z.string().min(1).max(TEXT_MAX).nullable(),
  analysis: MixAnalysisSchema,
  controls: MixControlsSchema.nullable(),
  track: MixTrackSchema.nullable(),
  created_at: z.iso.datetime(),
});
export type MixState = z.infer<typeof MixStateSchema>;

/** POST /api/mixes body. Extra fields (a whole AnalyzeMoodResponse as `analysis`) are dropped. */
export const CreateMixRequestSchema = z.object(
  {
    text: z
      .string()
      .trim()
      .max(TEXT_MAX, { error: `Keep the text under ${TEXT_MAX} characters.` })
      .nullish()
      .transform((s) => (s ? s : null)),
    analysis: MixAnalysisSchema,
    track: MixTrackSchema.nullish().transform((t) => t ?? null),
    controls: MixControlsSchema.nullish().transform((c) => c ?? null),
  },
  { error: 'Send a JSON object like {"analysis": {...}, "text": "..."}.' },
);
export type CreateMixRequest = z.input<typeof CreateMixRequestSchema>;

export const MixStorageSchema = z.enum(['mongo', 'stateless']);
export type MixStorage = z.infer<typeof MixStorageSchema>;

export const CreateMixResponseSchema = z.object({
  id: z.string().min(1),
  /** Absolute share URL (/mix/:id on the origin that served the request). */
  url: z.string().min(1),
  storage: MixStorageSchema,
});
export type CreateMixResponse = z.infer<typeof CreateMixResponseSchema>;

export const GetMixResponseSchema = z.object({
  id: z.string().min(1),
  mix: MixStateSchema,
  /** View count for stored mixes; null for stateless ids (nothing is stored). */
  views: z.number().int().min(0).nullable(),
  storage: MixStorageSchema,
});
export type GetMixResponse = z.infer<typeof GetMixResponseSchema>;

/** Rounds every float to 2 decimals and drops sub-second time so the codec round-trips exactly. */
export function normalizeMixState(state: MixState): MixState {
  const created = new Date(state.created_at);
  created.setUTCMilliseconds(0);
  const a = state.analysis;
  return MixStateSchema.parse({
    ...state,
    analysis: {
      ...a,
      valence: round2(a.valence),
      energy: round2(a.energy),
      signals: { ...a.signals, intensity: round2(a.signals.intensity) },
    },
    controls: state.controls
      ? { bpm: state.controls.bpm, drive: round2(state.controls.drive), tone: round2(state.controls.tone) }
      : null,
    created_at: created.toISOString(),
  });
}

/** Builds a validated, normalised MixState from a create request. */
export function mixStateFromRequest(req: z.output<typeof CreateMixRequestSchema>, now = new Date()): MixState {
  return normalizeMixState({
    v: MIX_STATE_VERSION,
    text: req.text,
    analysis: req.analysis,
    controls: req.controls,
    track: req.track,
    created_at: now.toISOString(),
  });
}

/* ---------------------------------------------------------------------------
 * Compact tuple (codec v1). Index-based enums are append-only: never reorder
 * MOOD_KEYS, SYNTH_PRESETS or ENGINES without bumping MIX_CODEC_VERSION.
 * ------------------------------------------------------------------------- */

const pct = z.number().int().min(0).max(100);
const idx = (n: number) => z.number().int().min(0).max(n - 1);
const str = (max: number) => z.string().max(max);

export const CompactMixSchema = z.tuple([
  str(TEXT_MAX).nullable(), // 0 text
  idx(MOOD_KEYS.length), // 1 mood
  pct, // 2 valence x100
  pct, // 3 energy x100
  z.number().int(), // 4 tempo
  str(16), // 5 key
  z.array(str(32)).max(8), // 6 genres
  idx(SYNTH_PRESETS.length), // 7 preset
  str(400), // 8 reasoning
  z.array(str(40)).max(16), // 9 keywords
  z.number().int().min(0).max(1000), // 10 negations
  pct, // 11 intensity x100
  idx(ENGINES.length), // 12 engine
  str(80).nullable(), // 13 model
  z.tuple([z.number().int(), pct, pct]).nullable(), // 14 controls [bpm, drive x100, tone x100]
  z.tuple([str(300), str(200), str(11).nullable()]).nullable(), // 15 track [name, artist, video id]
  z.number().int().min(0), // 16 created_at (unix seconds)
]);
export type CompactMix = z.infer<typeof CompactMixSchema>;

const to100 = (v: number) => Math.round(v * 100);

export function toCompactMix(state: MixState): CompactMix {
  const s = normalizeMixState(state);
  const a = s.analysis;
  return [
    s.text,
    MOOD_KEYS.indexOf(a.mood),
    to100(a.valence),
    to100(a.energy),
    a.tempo_bpm,
    a.key_scale,
    a.genre_tags,
    SYNTH_PRESETS.indexOf(a.synth_preset),
    a.reasoning_summary,
    a.signals.keywords,
    a.signals.negations,
    to100(a.signals.intensity),
    ENGINES.indexOf(a.engine),
    a.model ?? null,
    s.controls ? [s.controls.bpm, to100(s.controls.drive), to100(s.controls.tone)] : null,
    s.track ? [s.track.track_name, s.track.artist, s.track.video_id] : null,
    Math.floor(Date.parse(s.created_at) / 1000),
  ];
}

/** Validates a decoded tuple and expands it into a MixState. Throws a ZodError when invalid. */
export function fromCompactMix(raw: unknown): MixState {
  const t = CompactMixSchema.parse(raw);
  return MixStateSchema.parse({
    v: MIX_STATE_VERSION,
    text: t[0],
    analysis: {
      mood: MOOD_KEYS[t[1]],
      valence: t[2] / 100,
      energy: t[3] / 100,
      tempo_bpm: t[4],
      key_scale: t[5],
      genre_tags: t[6],
      synth_preset: SYNTH_PRESETS[t[7]],
      reasoning_summary: t[8],
      signals: { keywords: t[9], negations: t[10], intensity: t[11] / 100 },
      engine: ENGINES[t[12]],
      ...(t[13] ? { model: t[13] } : {}),
    },
    controls: t[14] ? { bpm: t[14][0], drive: t[14][1] / 100, tone: t[14][2] / 100 } : null,
    track: t[15] ? { track_name: t[15][0], artist: t[15][1], video_id: t[15][2] } : null,
    created_at: new Date(t[16] * 1000).toISOString(),
  });
}

/** Rebuilds the player-facing Track (all URLs derived from the video id, never stored). */
export function expandMixTrack(t: MixTrack): Track {
  if (t.video_id) {
    return {
      track_name: t.track_name,
      artist: t.artist,
      video_id: t.video_id,
      youtube_url: `https://www.youtube.com/watch?v=${t.video_id}`,
      youtube_music_url: `https://music.youtube.com/watch?v=${t.video_id}`,
      embed_url: `https://www.youtube.com/embed/${t.video_id}`,
      thumbnail: `https://i.ytimg.com/vi/${t.video_id}/hqdefault.jpg`,
      published_at: null,
    };
  }
  const q = encodeURIComponent(`${t.track_name} ${t.artist}`.trim());
  return {
    track_name: t.track_name,
    artist: t.artist,
    video_id: null,
    youtube_url: `https://www.youtube.com/results?search_query=${q}`,
    youtube_music_url: `https://music.youtube.com/search?q=${q}`,
    embed_url: null,
    thumbnail: null,
    published_at: null,
  };
}

/** Short, single-line excerpt for titles, cards and lists. */
export function mixSnippet(text: string | null, max = 120): string {
  if (!text) return '';
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}

/** JSON export of a mix (the Export button). Stable, documented shape. */
export const MixExportSchema = z.object({
  format: z.literal('text-mood-dj.mix'),
  format_version: z.literal(1),
  exported_at: z.iso.datetime(),
  id: z.string().nullable(),
  url: z.string().nullable(),
  mix: MixStateSchema,
});
export type MixExport = z.infer<typeof MixExportSchema>;
