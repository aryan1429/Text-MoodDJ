/**
 * Server-sent events for POST /api/analyze-mood with `Accept: text/event-stream`.
 * The server emits the stages in order; the client renders them as staged
 * telemetry and can show the result at `validated`, before the track lookup
 * finishes.
 *
 *   received -> (cache-hit | analyzing) -> validated -> track -> done
 *
 * Any failure after the stream has started is sent as one `error` event.
 */
import { z } from 'zod';
import { EngineSchema, AnalyzeMoodResponseSchema, TrackSchema, TrackStatusSchema } from './schema.js';

export const STREAM_STAGES = ['received', 'cache-hit', 'analyzing', 'validated', 'track', 'done'] as const;
export type StreamStage = (typeof STREAM_STAGES)[number];

export const StreamEventSchemas = {
  received: z.object({ chars: z.number().int().min(0) }),
  'cache-hit': z.object({ engine: EngineSchema }),
  analyzing: z.object({ engine: EngineSchema, model: z.string().optional() }),
  /** The full response with track_status "pending" (track still being looked up). */
  validated: AnalyzeMoodResponseSchema,
  track: z.object({
    track_status: TrackStatusSchema,
    track: TrackSchema.nullable(),
    meme_url: z.string().nullable(),
    legacy_emotion: z.string().nullable(),
  }),
  done: AnalyzeMoodResponseSchema,
  error: z.object({ status: z.number().int(), detail: z.string(), retry_after_s: z.number().optional() }),
} as const;

export type StreamEventName = keyof typeof StreamEventSchemas;
export type StreamEvent = {
  [K in StreamEventName]: { event: K; data: z.infer<(typeof StreamEventSchemas)[K]> };
}[StreamEventName];

/** Serialises one SSE frame. JSON never contains a raw newline, so one data line is enough. */
export function formatSse(event: StreamEventName, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export type RawSseEvent = { event: string; data: string };

/**
 * Incremental SSE parser (WHATWG event-stream rules that matter here): CRLF,
 * LF or CR line ends, multi-line `data`, comments (`:`) and an optional
 * space after the colon. Feed it decoded text chunks of any size.
 */
export function createSseParser(onEvent: (e: RawSseEvent) => void) {
  let buffer = '';
  let event = '';
  let data: string[] = [];

  const dispatch = () => {
    if (data.length) onEvent({ event: event || 'message', data: data.join('\n') });
    event = '';
    data = [];
  };

  const line = (l: string) => {
    if (l === '') return dispatch();
    if (l.startsWith(':')) return;
    const i = l.indexOf(':');
    const field = i === -1 ? l : l.slice(0, i);
    let value = i === -1 ? '' : l.slice(i + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  };

  return {
    feed(chunk: string) {
      buffer += chunk;
      let m: RegExpExecArray | null;
      const re = /\r\n|\n|\r/g;
      let last = 0;
      while ((m = re.exec(buffer))) {
        // A lone CR at the very end may be the first half of CRLF: wait for more.
        if (m[0] === '\r' && m.index === buffer.length - 1) break;
        line(buffer.slice(last, m.index));
        last = m.index + m[0].length;
      }
      buffer = buffer.slice(last);
    },
    /** Flushes a final event that was not followed by a blank line. */
    end() {
      if (buffer) line(buffer);
      buffer = '';
      dispatch();
    },
  };
}

/** Validates a raw SSE frame against the event schemas. Unknown events return null. */
export function parseStreamEvent(raw: RawSseEvent): StreamEvent | null {
  if (!(raw.event in StreamEventSchemas)) return null;
  const name = raw.event as StreamEventName;
  let json: unknown;
  try {
    json = JSON.parse(raw.data);
  } catch {
    return null;
  }
  const parsed = StreamEventSchemas[name].safeParse(json);
  return parsed.success ? ({ event: name, data: parsed.data } as StreamEvent) : null;
}
