# Text Mood DJ: Backend API

The backend is a set of **Vercel Functions** in `frontend/api/` (TypeScript, Node.js runtime, Web-standard
`Request -> Response` handlers). They deploy with the Vite app from the same Vercel project (Root Directory
`frontend/`). Contracts are **zod schemas in `frontend/shared/`**, imported by both the functions and the browser
app, so a response that leaves the server has already been validated against the schema the client parses it with.

The legacy FastAPI backend on Render (`https://text-mooddj.onrender.com`) is **not modified**. It is only called
server-to-server, by mood seed text, to fetch a YouTube track and a GIF (the user's words never reach it).

- [Modes: keyless vs keyed](#modes-keyless-vs-keyed)
- [Routes](#routes)
- [Schemas](#schemas)
- [Middleware](#middleware)
- [Storage adapter and Mongo schema](#storage-adapter-and-mongo-schema)
- [Caching](#caching)
- [Streaming (SSE)](#streaming-sse)
- [Environment variables](#environment-variables)
- [Enable Groq and MongoDB on Vercel](#enable-groq-and-mongodb-on-vercel)
- [Local development and tests](#local-development-and-tests)
- [File map](#file-map)

---

## Modes: keyless vs keyed

Every secret is optional. The app works fully without any of them and upgrades itself when they appear (after a
redeploy, since Vercel reads env vars at deploy time).

| Capability | Keyless (default) | With `GROQ_API_KEY` | With `MONGODB_URI` |
|---|---|---|---|
| Mood engine | Deterministic lexicon heuristic (`shared/heuristics.ts`) | Groq LLM (`openai/gpt-oss-120b`, retry on `qwen/qwen3.8-27b`), heuristic on any LLM failure | (unchanged) |
| Shared mixes | **Stateless ids**: the id is the compressed mix, links work forever on any deployment, no view count | (unchanged) | **Stored ids**: 8-character nanoid, `mixes` collection, view counts. Stateless ids keep working. |
| Analysis cache | In-memory LRU per warm instance, 1 h, 500 entries | Keyed by model instead of lexicon version | Mongo `cache` collection, 7-day TTL, behind the memory LRU |
| Rate limits | In-memory sliding window per instance (best effort) | (unchanged) | Shared fixed window in Mongo `ratelimits` for the `analyze` and `mixCreate` policies |
| Health `storage` | `"stateless"` | | `"mongo"` |

"Best effort" means: Vercel runs several instances and recycles them, so a client spread over instances can exceed
an in-memory limit, and a cache hit is only likely on a warm instance. It is still enough to blunt bursts and keep
the free Groq quota safe; MongoDB makes both exact across instances.

**Degraded keyed mode.** If MongoDB is configured but unreachable, `MongoStore` opens a 30-second circuit breaker
and falls back per call: new mixes get stateless ids, the cache and limiter use memory, and only reading a *stored*
id answers `503`. Nothing else fails.

---

## Routes

All JSON responses carry `cache-control: no-store` unless stated, `x-content-type-options: nosniff`, and every
rate-limited route sends `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` and `RateLimit-Policy`
(`20;w=60`). Errors are `{ "detail": "<plain-language message>", ... }`.

| Method | Path | Purpose | Limit |
|---|---|---|---|
| `GET` | `/api/health` | Engines and storage mode, version (`2.0.0+<sha>`), uptime. Never returns secrets. | none |
| `POST` | `/api/analyze-mood` | Analyse text; JSON or SSE stages | 20 / min / IP (shared) |
| `GET` | `/api/track?mood=` | A fresh legacy track pick for a mood (polled while Render wakes) | 40 / min / IP (memory) |
| `POST` | `/api/mixes` | Create a shareable mix | 30 / hour / IP (shared) |
| `GET` | `/api/mixes/:id` | Read a mix | 120 / min / IP (memory) |
| `GET` | `/mix/:id` | The app with per-mix `<title>`, description, Open Graph / Twitter tags (rewrite to `/api/mix?id=`) | 120 / min / IP (memory) |
| `GET` | `/api/og?id=` | 1200x630 PNG Open Graph card | 120 / min / IP (memory) |

### `POST /api/analyze-mood`

Request `{ "text": string }` (trimmed, 1..2000 characters, body ≤ 16 KB, `content-type: application/json`).

| Status | When |
|---|---|
| 200 | `AnalyzeMoodResponse` (JSON) or an SSE stream (`Accept: text/event-stream`) |
| 400 | Empty / too long text, invalid JSON, wrong shape |
| 413 / 415 | Body too large / not JSON |
| 429 | Rate limited: `{ detail, error: "rate_limited", retry_after_s, limit, window_s }` + `Retry-After` |
| 500 | The engine produced something the schema rejects (should not happen) |

Response headers: `x-cache: HIT|MISS`, `x-mood-engine: groq-llm|heuristic` (JSON mode). The body's `cached` field
matches `x-cache`. When the legacy track server is asleep the analysis answers with `track_status: "pending"` after
a 2 s grace period (5 s when streaming) and the client polls `GET /api/track?mood=`.

```bash
curl -s https://<deployment>/api/analyze-mood -H 'content-type: application/json' \
  -d '{"text":"Stuck in traffic and absolutely furious"}'
```

### `POST /api/mixes`

```jsonc
{
  "text": "Can't wait for the weekend!!",        // optional; null / "" = keep the words private
  "analysis": { /* MoodAnalysis + engine (+ model) — a whole AnalyzeMoodResponse is accepted, extras dropped */ },
  "track": { "track_name": "…", "artist": "…", "video_id": "abcdefghijk" },   // optional, video_id may be null
  "controls": { "bpm": 142, "drive": 0.72, "tone": 0.72 }                     // optional
}
```

`201` `{ "id": "…", "url": "https://<origin>/mix/<id>", "storage": "mongo" | "stateless" }` with
`location: /api/mixes/<id>`. `400` names the failing field (for example `Invalid option… (analysis.mood)`),
`413` above 32 KB, `429` after 30 mixes in an hour.

A track keeps only its title, artist and YouTube video id. **Every URL is rebuilt from the id** (`expandMixTrack`),
so a hand-made link can never point the embedded player, a thumbnail or a link at another site.

### `GET /api/mixes/:id`

`200` `{ id, mix: MixState, views: number | null, storage }`. `views` counts reads of stored mixes (this route and
the `/mix/:id` page; the OG card does not count). Stateless responses are immutable:
`Cache-Control: public, max-age=3600, immutable` and `CDN-Cache-Control: public, max-age=31536000, immutable`.

| Status | When |
|---|---|
| 400 | Malformed id, or a stateless id that does not decompress / parse / validate |
| 404 | No such stored mix, or a stored id on a deployment without MongoDB |
| 503 | MongoDB unreachable (stored ids only), `Retry-After: 30` |

### `GET /mix/:id`

`vercel.json` rewrites `/mix/:id` to `/api/mix?id=:id`. The function reads the built `dist/index.html` (bundled
into the function with `includeFiles`) and replaces the generic head with escaped per-mix tags:

- `<title>` `Joy mix: “Can't wait for the weekend…” · Text Mood DJ`, `description`, `theme-color` (mood glow),
  `robots: noindex`, `canonical`
- `og:type music.song`, `og:title`, `og:description`, `og:url`, `og:image` → `/api/og?id=<id>` (1200x630 PNG),
  `twitter:card summary_large_image` and friends
- `<html data-mood="joy">`, so the first paint is already in the mood's colours
- `<script type="application/json" id="tmd-mix">{ id, mix, views, storage }</script>`: the SPA hydrates from it
  without a second request (`<`, `>`, `&`, U+2028/9 are escaped as `\uXXXX`)

Unknown, damaged or unreachable ids still get the app shell (status 404 / 400 / 503) with the generic tags; the SPA
then shows a "This mix couldn't be opened" banner. For 400 / 404 the reason is embedded as
`<script type="application/json" id="tmd-mix-error">{ id, status, detail }</script>` (plus `robots: noindex`), so
the SPA shows it without calling `/api/mixes/:id` again; a 503 page carries nothing and the SPA retries the API. If the template cannot be loaded at all, the function redirects
to `/?mix=<id>`, which the SPA also understands. Stateless pages are CDN-cacheable
(`CDN-Cache-Control: public, max-age=86400, stale-while-revalidate=604800`, browsers revalidate); stored ones are
`no-store` because they count views.

### `GET /api/og?id=`

Mood-accent gradient, mood name and tagline, two genre tags, a quote snippet (when the sharer included text),
Tempo / Key / Preset tiles, valence and energy bars, and an equalizer drawn from the mix's tempo and energy. Without
an id, or for an unknown one, it renders the brand card (so crawlers always get an image). Rendered with
`@vercel/og` (satori + resvg-wasm) in the Node runtime, default Geist font, no network fetches.

---

## Schemas

All in `frontend/shared/` and exported for both sides.

| Schema | File | Notes |
|---|---|---|
| `AnalyzeMoodRequestSchema`, `MoodAnalysisSchema`, `AnalyzeMoodResponseSchema`, `TrackSchema`, `TrackResponseSchema`, `HealthResponseSchema`, `ApiErrorSchema` | `schema.ts` | M2 contracts (unchanged) |
| `MixTrackSchema` | `mix.ts` | `{ track_name ≤ 300, artist ≤ 200, video_id: /^[A-Za-z0-9_-]{11}$/ \| null }` |
| `MixControlsSchema` | `mix.ts` | `{ bpm: int 60..180, drive: 0..1, tone: 0..1 }` |
| `MixAnalysisSchema` | `mix.ts` | `MoodAnalysisSchema` + `engine` + optional `model` (≤ 80) |
| `MixStateSchema` | `mix.ts` | `{ v: 1, text: string ≤ 2000 \| null, analysis, controls \| null, track \| null, created_at: ISO }` |
| `CreateMixRequestSchema`, `CreateMixResponseSchema`, `GetMixResponseSchema` | `mix.ts` | Route bodies above |
| `CompactMixSchema` | `mix.ts` | The 17-slot tuple the stateless codec stores (see below) |
| `MixExportSchema` | `mix.ts` | `{ format: "text-mood-dj.mix", format_version: 1, exported_at, id, url, mix }` (Export JSON) |
| `StreamEventSchemas` | `stream.ts` | One schema per SSE event |
| `MOOD_THEME`, `PRESET_LABELS` | `moodTheme.ts` | Mood names, taglines and colours shared by the UI, the mix page and the OG card |

### Stateless mix ids (codec v1)

```
id = "1" + base64url( deflate-raw( JSON( compact tuple ) ) )
```

The tuple is `[text, moodIdx, valence×100, energy×100, tempo, key, genres, presetIdx, reasoning, keywords,
negations, intensity×100, engineIdx, model, [bpm, drive×100, tone×100] | null, [name, artist, videoId] | null,
created_at (unix s)]`. Enum indexes are append-only (changing `MOOD_KEYS`, `SYNTH_PRESETS` or `ENGINES` order
requires a new codec version). Floats are rounded to 2 decimals and time to the second before encoding, so
`decode(encode(m))` equals `m` exactly; the encoding is deterministic, so sharing the same mix twice gives the same
link. A typical mix is ~300 characters; a full 2,000-character text stays under the 6,000-character id cap.

Decoding treats the id as untrusted: shape regex, length cap, inflate bounded to 24 KB (`maxOutputLength`, no zip
bombs), `JSON.parse`, then zod on the tuple and again on the expanded `MixState`.

Stored ids are `nanoid(8)` from `crypto.randomBytes` over nanoid's 64-symbol alphabet (48 bits). The shape tells the
two apart: exactly 8 characters is stored, `1` + 16..5,999 characters is stateless.

---

## Middleware

`frontend/api/_lib/middleware.ts`

```ts
const rl = await rateLimit(req, store, POLICIES.analyze);
if (rl.blocked) return rl.blocked;     // 429 + Retry-After + RateLimit-* headers, friendly detail
// …
return json(body, 200, rl.headers);    // RateLimit-* headers on success too
```

| Policy | Limit | Store | 429 message |
|---|---|---|---|
| `analyze` | 20 / 60 s | shared (Mongo when configured) | "That's 20 analyses in a minute. Try again in 12 s." |
| `mixCreate` | 30 / 1 h | shared | "You've shared 30 mixes this hour. You can share again in 10 min." |
| `track` | 40 / 60 s | memory | "Too many track requests. Try again in 3 s." |
| `read` | 120 / 60 s | memory | "Too many requests. Try again in 5 s." |

- The client key is `sha256("tmd-rl-v1" + IP)` (22 characters); raw IPs are never stored. The IP is the first hop of
  `x-forwarded-for` (set by Vercel's edge), then `x-real-ip`.
- **Memory limiter**: sliding-window counter. The previous window's count is weighted by how much of it still
  overlaps (`prev × (1 − elapsed) + current`), so a burst at a window boundary cannot double the limit.
  `Retry-After` is computed exactly from that formula. LRU-bounded at 10,000 keys.
- **Mongo limiter**: fixed window, one document per `<policy>:<key>:<window index>`, atomic
  `findOneAndUpdate({ $inc: { count: 1 }, $setOnInsert: { expiresAt } }, { upsert: true })`; a duplicate-key race
  on the first insert is retried once. Documents expire via TTL one minute after their window.
- Other helpers: `wantsEventStream(req)`, `publicOrigin(req)` (validated `x-forwarded-host` / `host`, used for
  absolute share and OG URLs), `routeParam(req, "id")` (query first, then the last path segment).
- `readJson(req, maxBytes)` in `http.ts` enforces content type and size before parsing.

The client turns a 429 into the same plain-language copy (`classifyError`, `mixErrorMessage`): the analysis error
panel ("Easy on the decks") or a toast for sharing.

---

## Storage adapter and Mongo schema

```ts
interface Store {
  kind: 'mongo' | 'stateless';
  createMix(state): Promise<{ id; storage }>;
  getMix(id, { countView? }): Promise<{ status: 'ok', state, views, storage } | { status: 'not-found' | 'invalid' | 'unavailable', detail }>;
  getCachedAnalysis(key): Promise<CachedAnalysis | undefined>;
  setCachedAnalysis(key, value): Promise<void>;
  hitRateLimit(policy, clientKey): Promise<RateLimitResult>;
}
```

`getStore(config)` picks the adapter once per instance (`frontend/api/_lib/store/index.ts`).

**Connection reuse.** One `MongoClient` per instance, cached on `globalThis` (keyed by URI) and shared by every
invocation: `maxPoolSize 5`, `minPoolSize 0`, `maxIdleTimeMS 15000` (frozen serverless instances drop idle sockets
early), `serverSelectionTimeoutMS 3000`, `connectTimeoutMS 3000`, `socketTimeoutMS 8000`, `appName text-mood-dj`.
A failed connect is forgotten so the next call retries. Indexes are created once per instance (idempotent).

Database: `MONGODB_DB` (default `textmooddj`).

| Collection | Document | Indexes |
|---|---|---|
| `mixes` | `{ _id: nanoid(8), state: MixState, createdAt: Date, views: number }` | `{ createdAt: -1 }` |
| `cache` | `{ _id: sha256 hex, value: { analysis, engine, model? }, expiresAt: Date }` | TTL `{ expiresAt: 1 }`, `expireAfterSeconds: 0` |
| `ratelimits` | `{ _id: "<policy>:<hashed ip>:<window>", count: number, expiresAt: Date }` | TTL `{ expiresAt: 1 }`, `expireAfterSeconds: 0` |

Reads re-validate stored documents with zod (`MixStateSchema`, `CachedAnalysisSchema`), so a hand-edited or
older document can never reach the client unchecked. Cache reads also filter on `expiresAt > now`, because the TTL
monitor only runs about once a minute.

---

## Caching

| What | Key | Where | TTL |
|---|---|---|---|
| Analysis | `sha256(engineId + "\0" + canonicalText)` hex. `engineId` is `heuristic:<HEURISTIC_VERSION>` or `llm:<model>`; canonical text is NFC, whitespace-collapsed, case kept (caps change intensity). The raw text never appears in a key. | Memory LRU (L1) + Mongo `cache` (L2, when configured) | 1 h memory, 7 d Mongo |
| Stateless mix JSON | URL | Vercel CDN (`CDN-Cache-Control`) and browsers | 1 y CDN, 1 h browser |
| Stateless mix page | URL | CDN | 1 d + 7 d stale-while-revalidate; browsers revalidate |
| OG card | URL | CDN + browsers | stateless: immutable; stored: 7 d CDN / 1 h browser; brand: 1 d / 1 h |

A failed LLM call answers with the heuristic and is **not** cached under the LLM key, so a flaky provider never
pins a fallback result. Bumping `HEURISTIC_VERSION` (or changing the model) invalidates the cache naturally.
`stale-while-revalidate` is only ever sent to the CDN, never in a browser `Cache-Control`.

---

## Streaming (SSE)

`POST /api/analyze-mood` with `Accept: text/event-stream` answers `200` with `content-type: text/event-stream`,
`cache-control: no-cache, no-transform` and `x-accel-buffering: no`, then one frame per stage:

```
event: received
data: {"chars":21}

event: analyzing            (or  event: cache-hit  data: {"engine":"heuristic"})
data: {"engine":"heuristic"}

event: validated
data: { …AnalyzeMoodResponse with track_status "pending" }

event: track
data: {"track_status":"ready","track":{…},"meme_url":"…","legacy_emotion":"joy"}

event: done
data: { …final AnalyzeMoodResponse }
```

A failure after the stream started is one `event: error` frame (`{ status, detail }`). Validation errors and 429s
happen before the stream starts, so they are ordinary JSON responses with the right status. If the client goes
away, the stream is cancelled and the legacy lookup is aborted.

Client (`analyzeMoodStream` in `src/api.ts`): `fetch` + `ReadableStream` + the incremental parser in
`shared/stream.ts` (CRLF / LF / CR line ends, multi-line data, comments, chunk-split frames). Every event is
validated against its schema. The UI shows the result as soon as `validated` arrives (the lexicon answers in a few
milliseconds; the legacy track can take seconds), lights the stage trail as events arrive, and keeps the stage
timings in the telemetry panel. It falls back to the plain JSON call when streams are unavailable, when the response
is not `text/event-stream` (a proxy, an older deployment), or when the stream breaks before `validated`.

---

## Environment variables

Server-only variables are read with `process.env` in `frontend/api/_lib/env.ts` and are never logged or returned.
`.env*` files are git-ignored; `frontend/.env.example` lists the names.

| Name | Required | Default | Used for |
|---|---|---|---|
| `GROQ_API_KEY` | no | (none: heuristic engine) | LLM mood engine |
| `GROQ_MODEL` | no | `openai/gpt-oss-120b` | Primary model |
| `GROQ_FALLBACK_MODEL` | no | `qwen/qwen3.8-27b` | Retry model |
| `MONGODB_URI` | no | (none: stateless) | MongoStore |
| `MONGODB_DB` | no | `textmooddj` | Database name |
| `LEGACY_API_BASE` | no | `https://text-mooddj.onrender.com` | Legacy track lookups |
| `VITE_MOOD_API_BASE` | no | same origin | Points a local build at a deployed API (browser-visible, never a secret) |
| `VERCEL_URL`, `VERCEL_GIT_COMMIT_SHA` | set by Vercel | | Mix page template fallback, health version |

## Enable Groq and MongoDB on Vercel

1. **MongoDB Atlas**: create a cluster (M0 is enough), a database user with `readWrite` on `textmooddj`, and
   allow Vercel to connect (Atlas → Network Access: `0.0.0.0/0`, or the Vercel integration's IP list on paid plans).
   Copy the `mongodb+srv://…` connection string.
2. **Groq**: create an API key at console.groq.com.
3. Add the variables to the project (dashboard: Project → Settings → Environment Variables, or the CLI from
   `frontend/`):

   ```bash
   vercel env add GROQ_API_KEY production     # paste when prompted; repeat for "preview" if wanted
   vercel env add MONGODB_URI production
   vercel env add MONGODB_DB production       # optional: textmooddj is the default
   ```

4. Redeploy (`vercel --prod`, or push to `main`): env vars are read at deploy time.
5. Check: `GET /api/health` shows `"engines":{"llm":true,…}` and `"storage":"mongo"`; a new share link is 8
   characters long; `GET /api/mixes/<id>` returns a growing `views` count; the second identical analysis answers
   `x-cache: HIT` from any instance. The collections and indexes are created on first use.

Rollback is removing the variables and redeploying; stateless links created meanwhile keep working, stored ones
answer 404 until MongoDB is configured again.

## Local development and tests

```bash
cd frontend
npm ci
npm run dev          # Vite on :5173 + the functions in ./api (dev/apiDevPlugin.ts), SSE streamed
npm run typecheck    # tsc -b (app, node, api + tests)
npm run lint
npm test             # vitest: 148 tests
npm run build
```

The dev plugin mirrors Vercel's file-system routing (`api/mixes/index.ts`, `api/mixes/[id].ts`) and serves
`/mix/:id` through `handleMixPage()` with Vite's own `index.html`, so the per-mix head works locally too. Optional
server variables go in `frontend/.env.local` (git-ignored). `vercel dev` also works, from the repository root (Root
Directory is `frontend/`) on port 5173 or 5174 (the only local origins the legacy Render CORS allows). Under
`vercel dev`, `/mix/:id` uses the dev server's live `index.html` (`localDevHost()` in `api/mix.ts`), and the SPA
rewrite skips Vite's `/@vite/*`, `/@react-refresh` and `/@id/*` paths. Each function call runs in a fresh process
there, so the in-memory cache and rate limits reset on every request: check `cached: true` and 429s with `npm run dev`.

| Test file | Covers |
|---|---|
| `tests/m3-backend.test.ts` | Codec round-trip, tampering, zip bomb, determinism; id shapes; cache key; IP hashing; sliding and fixed window maths and headers; SSE parser and frame validation; mix page escaping and tag replacement; `publicOrigin` / `routeParam`; `/api/mixes` routes, 400 / 404 / 413 / 429; `/mix/:id` statuses and redirect; streamed stages and cache HIT; MongoStore against an in-memory fake driver (ids, views, TTL cache, shared limiter, circuit breaker) |
| `tests/m3-client.test.ts` | Route parsing, share payload accepted by the server schema, mix → result round trip, recent-mix list, the hook reducer (validated → resolve, hydrate, leaving shared mode) |
| `tests/api.test.ts`, `tests/logic.test.ts`, `tests/heuristics.test.ts`, `tests/audio-theory.test.ts` | M2 engine, routes, schemas, highlight, music theory |

## File map

```
frontend/
  api/
    analyze-mood.ts        POST: JSON or SSE stages, cache, rate limit, legacy track
    track.ts               GET: legacy track for a mood
    health.ts              GET: engines + storage mode
    mixes/index.ts         POST: create a mix
    mixes/[id].ts          GET: read a mix
    mix.ts                 GET /mix/:id page (rewrite target)
    og.ts                  GET: OG card PNG
    _lib/
      store/{index,types,stateless,mongo}.ts   storage adapter
      codec.ts             stateless id encode / decode
      cache.ts             cache key, IP hash, LRU
      rateLimit.ts         policies, sliding + fixed window, headers
      middleware.ts        rateLimit(), wantsEventStream(), publicOrigin(), routeParam()
      mixPage.ts           head injection + escaping
      engine.ts groq.ts legacy.ts http.ts env.ts ids.ts
  shared/  schema.ts mix.ts stream.ts moodTheme.ts constants.ts heuristics.ts lexicon.ts music.ts highlight.ts
  vercel.json              framework vite, function config (includeFiles dist/index.html for api/mix.ts), rewrites
```
