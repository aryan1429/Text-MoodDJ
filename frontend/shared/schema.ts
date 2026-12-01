/**
 * Zod schemas for the mood API. The server validates every response it sends
 * with these, and the client parses every response it receives with the same
 * schemas, so the contract cannot drift silently.
 */
import { z } from 'zod';
import {
  ENGINES,
  GENRE_TAGS_MAX,
  KEYWORDS_MAX,
  MOOD_KEYS,
  REASONING_MAX,
  SYNTH_PRESETS,
  TEMPO_MAX,
  TEMPO_MIN,
  TEXT_MAX,
  TEXT_MIN,
} from './constants.js';

export const MoodSchema = z.enum(MOOD_KEYS);
export const SynthPresetSchema = z.enum(SYNTH_PRESETS);
export const EngineSchema = z.enum(ENGINES);

/** "A minor", "F# major", "Bb minor". */
export const KEY_SCALE_RE = /^(C|C#|Db|D|D#|Eb|E|F|F#|Gb|G|G#|Ab|A|A#|Bb|B) (major|minor)$/;

export const AnalyzeMoodRequestSchema = z.object(
  {
    text: z
      .string({ error: 'text is required and must be a string.' })
      .transform((s) => s.trim())
      .pipe(
        z
          .string()
          .min(TEXT_MIN, { error: 'Type a few words first.' })
          .max(TEXT_MAX, { error: `Keep it under ${TEXT_MAX} characters.` }),
      ),
  },
  { error: 'Send a JSON object like {"text": "..."}.' },
);
export type AnalyzeMoodRequest = z.infer<typeof AnalyzeMoodRequestSchema>;

export const SignalsSchema = z.object({
  /** Words or short phrases from the user's text that drove the result (lowercase). */
  keywords: z.array(z.string().min(1).max(40)).max(KEYWORDS_MAX),
  negations: z.number().int().min(0),
  /** 0..1 emphasis from punctuation, caps, elongation, emoji and intensifiers. */
  intensity: z.number().min(0).max(1),
});
export type Signals = z.infer<typeof SignalsSchema>;

/** The deterministic musical reading of a text (shared by both engines). */
export const MoodAnalysisSchema = z.object({
  mood: MoodSchema,
  valence: z.number().min(0).max(1),
  energy: z.number().min(0).max(1),
  tempo_bpm: z.number().int().min(TEMPO_MIN).max(TEMPO_MAX),
  key_scale: z.string().regex(KEY_SCALE_RE),
  genre_tags: z.array(z.string().min(1).max(32)).min(1).max(GENRE_TAGS_MAX),
  synth_preset: SynthPresetSchema,
  reasoning_summary: z.string().min(1).max(REASONING_MAX),
  signals: SignalsSchema,
});
export type MoodAnalysis = z.infer<typeof MoodAnalysisSchema>;

/** Track as returned by the legacy backend (unknown extra fields are dropped). */
export const TrackSchema = z.object({
  track_name: z.string(),
  artist: z.string().default(''),
  youtube_url: z.string().nullish(),
  youtube_music_url: z.string().nullish(),
  embed_url: z.string().nullish(),
  thumbnail: z.string().nullish(),
  video_id: z.string().nullish(),
  published_at: z.string().nullish(),
});
export type Track = z.infer<typeof TrackSchema>;

export const TrackStatusSchema = z.enum(['ready', 'pending', 'unavailable']);
export type TrackStatus = z.infer<typeof TrackStatusSchema>;

export const AnalyzeMoodResponseSchema = MoodAnalysisSchema.extend({
  engine: EngineSchema,
  model: z.string().optional(),
  latency_ms: z.number().int().min(0),
  cached: z.boolean(),
  /** `pending`: the track server is slow or asleep; fetch GET /api/track?mood= next. */
  track_status: TrackStatusSchema,
  track: TrackSchema.nullable(),
  meme_url: z.string().nullable(),
  /** The label the legacy keyword detector gave the seed text (sanity check). */
  legacy_emotion: z.string().nullable(),
});
export type AnalyzeMoodResponse = z.infer<typeof AnalyzeMoodResponseSchema>;

export const TrackQuerySchema = z.object({ mood: MoodSchema });

export const TrackResponseSchema = z.object({
  mood: MoodSchema,
  track_status: TrackStatusSchema,
  track: TrackSchema.nullable(),
  meme_url: z.string().nullable(),
  legacy_emotion: z.string().nullable(),
});
export type TrackResponse = z.infer<typeof TrackResponseSchema>;

export const HealthResponseSchema = z.object({
  ok: z.boolean(),
  version: z.string(),
  engines: z.object({ llm: z.boolean(), heuristic: z.literal(true) }),
  storage: z.enum(['mongo', 'stateless']),
  uptime_s: z.number().int().min(0),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ApiErrorSchema = z.object({
  detail: z.string(),
  retry_after_s: z.number().optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
