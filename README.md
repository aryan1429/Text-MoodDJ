# Text Mood DJ

**Type how you feel. Get a mood readout, a live synth mix generated in your browser, a matching track, and a link
that lets anyone hear the exact same mix.**

Live: [text-mood-dj.vercel.app](https://text-mood-dj.vercel.app) (production updates when
`feat/ui-backend-overhaul` is merged) · Docs: [Backend API](docs/BACKEND_API.md) ·
[Design system](docs/DESIGN_SYSTEM.md) · [UI audit](docs/UI_AUDIT.md) · [Roadmap](docs/ROADMAP.md) ·
[GitHub playbook](docs/GITHUB_PLAYBOOK.md)

## Features

- **Mood engine with two brains.** A Groq-hosted LLM when `GROQ_API_KEY` is set; otherwise (or on any LLM
  failure) a deterministic lexicon engine that handles negation ("not happy"), intensifiers, caps, elongation and
  emoji. Either way: one of 8 moods, valence, energy, tempo, key, genre tags, a synth preset, a short "why", and the
  words that set the mood, highlighted in your text.
- **Live mix.** A procedural Web Audio synth (pad, arpeggio, bass, drums, reverb, drive, limiter) plays the reading:
  Play/Stop, volume fader, tone and drive knobs, BPM nudge, visualizer. Every control is a keyboard slider.
- **Mood telemetry.** Valence and energy meters, tempo / key / preset, engine badge, latency, cache hit, negations,
  intensity, and the server-sent pipeline stages with their timings.
- **Streamed progress.** The analysis streams `received → reading / cache hit → validated → track → done` over
  server-sent events; the result appears at "validated", before the track lookup finishes. Plain JSON is the
  fallback.
- **Shareable mixes.** *Share mix* creates a `/mix/:id` link (native share sheet on phones, copied with a toast
  elsewhere). Opening it restores the exact state: mood colours, telemetry, synth tempo and knobs, and the track,
  with a "Shared mix" banner and a **Remix** button. Links unfurl with a per-mix title, description and a generated
  1200x630 Open Graph card. You choose whether your words go into the link.
- **Recent mixes** drawer (side panel on desktop, bottom sheet on phones), **Export JSON** of the current mix, and
  local history of your last 10 analyses. Nothing personal is stored server-side unless you share it.
- **Rate limits with friendly copy** (20 analyses a minute, 30 shared mixes an hour) and an analysis cache.
- **Accessible and mood-reactive.** Dark reading surface whose accent cross-fades with the mood (AA contrast for
  every mood), 44 px targets, one polite live region, focus management, native `<dialog>`, reduced motion
  respected, 375 px to ultrawide.
- **Works with zero secrets** and upgrades itself when Groq and MongoDB are configured.

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser · React 19 + Vite SPA"]
    UI["Composer · Deck · Telemetry<br/>Share · Recent mixes · Banner"]
    Synth["Web Audio synth"]
  end

  subgraph Vercel["Vercel project text-mood-dj (Root Directory frontend/)"]
    CDN["Static SPA (dist/) on the CDN"]
    subgraph Fn["Vercel Functions · frontend/api (Node.js, TypeScript)"]
      AM["POST /api/analyze-mood<br/>JSON or SSE stages"]
      MX["POST /api/mixes<br/>GET /api/mixes/:id"]
      MP["GET /mix/:id<br/>SPA + per-mix OG tags"]
      OG["GET /api/og<br/>1200x630 PNG"]
      TR["GET /api/track"]
      HL["GET /api/health"]
      MW["middleware: rate limit · cache · zod"]
      ST["Store adapter<br/>MongoStore | StatelessStore"]
    end
  end

  Shared["frontend/shared<br/>zod schemas · heuristics · mix codec · SSE"]
  Groq["Groq LLM<br/>(optional, GROQ_API_KEY)"]
  Mongo[("MongoDB<br/>mixes · cache · ratelimits<br/>(optional, MONGODB_URI)")]
  Legacy["Legacy FastAPI on Render<br/>(tracks + GIFs, unchanged)"]

  UI -- "fetch / SSE" --> AM
  UI --> MX
  UI --> TR
  UI -. "share link" .-> MP
  MP -. "og:image" .-> OG
  UI --> Synth
  AM --> MW
  MX --> MW
  MW --> ST
  ST --> Mongo
  AM --> Groq
  AM -- "mood seed text, server-to-server" --> Legacy
  TR --> Legacy
  Shared -. "imported by" .-> UI
  Shared -. "imported by" .-> Fn
  CDN --> Browser
```

- **One contract.** Request and response shapes live in `frontend/shared/*.ts` as zod schemas. The functions
  validate what they send; the browser parses what it receives with the same schemas.
- **Keyless vs keyed.** Without `MONGODB_URI`, a mix id is the mix itself (versioned, deflate-compressed, base64url,
  validated on decode), the cache and rate limits live in memory per instance. With it, mixes get 8-character ids
  and view counts, the cache has a 7-day TTL, and limits are shared. See
  [Backend API › Modes](docs/BACKEND_API.md#modes-keyless-vs-keyed).
- **The legacy Render backend is read-only.** It is only asked for a track by mood seed text, so your words never
  leave the Vercel functions.

## Local development

Requirements: Node.js 20+ and npm.

```bash
git clone https://github.com/aryan1429/Text-MoodDJ.git
cd Text-MoodDJ/frontend
npm ci
npm run dev        # http://localhost:5173 — the SPA plus the functions in ./api (SSE streamed, /mix/:id works)
```

| Script | What it does |
|---|---|
| `npm run dev` | Vite dev server with the API dev plugin (`dev/apiDevPlugin.ts`) |
| `npm run typecheck` | `tsc -b` for the app, the Vite config and the API + tests |
| `npm run lint` | ESLint |
| `npm test` | Vitest (148 tests: engine, schemas, codec, rate limiters, cache key, SSE, routes, Mongo store, reducer) |
| `npm run build` | Typecheck + production build to `dist/` |

`vercel dev` works too: run it from the **repository root** (the Vercel project's Root Directory is `frontend/`),
after `vercel link --yes --project text-mood-dj`, e.g. `vercel dev --listen 5174` (5173 / 5174 are the only local
origins the legacy server's CORS allows). It starts a fresh process per function call, so the in-memory cache and
rate limits never carry over there; use `npm run dev` to see `cached: true` and 429s locally.

## Environment

All optional. Server-only values go in `frontend/.env.local` locally (git-ignored) and in the Vercel project's
environment variables in production; see `frontend/.env.example`.

| Variable | Default | Effect |
|---|---|---|
| `GROQ_API_KEY` | none | Enables the LLM engine (heuristic otherwise) |
| `GROQ_MODEL` / `GROQ_FALLBACK_MODEL` | `openai/gpt-oss-120b` / `qwen/qwen3.8-27b` | Models |
| `MONGODB_URI` | none | Enables MongoStore (stored mixes, shared cache and limits) |
| `MONGODB_DB` | `textmooddj` | Database name |
| `LEGACY_API_BASE` | `https://text-mooddj.onrender.com` | Track source |
| `VITE_MOOD_API_BASE` | same origin | Point a local build at a deployed API (browser-visible) |

How to turn on Groq and MongoDB in production: [Backend API › Enable Groq and MongoDB on Vercel](docs/BACKEND_API.md#enable-groq-and-mongodb-on-vercel).

## Deployment

The Vercel project `text-mood-dj` deploys `frontend/` on every push (previews for branches, production for `main`):
framework Vite, `dist/` output, functions from `frontend/api`, rewrites in `frontend/vercel.json` (`/mix/:id` to
the mix page function, everything else that is not a file or `/api` to the SPA). Release steps and the preview /
merge checklist are in the [GitHub playbook](docs/GITHUB_PLAYBOOK.md).

## Repository layout

```
frontend/            the app (deployed)
  src/               React UI, Web Audio engine, hooks
  api/               Vercel Functions (backend)
  shared/            zod schemas and logic shared by both
  tests/             Vitest suites
  dev/               Vite dev plugin that serves ./api locally
docs/                design system, UI audit, backend API, roadmap, playbook
backend/             legacy FastAPI service on Render (tracks and GIFs; not modified, see roadmap)
```

## Known limits

- Without `MONGODB_URI`, rate limits and the cache are per serverless instance (best effort), and share links are
  long and cannot be revoked.
- Tracks come from the legacy free-tier server, which can take up to a minute to wake; the live mix works meanwhile.
  When its YouTube quota is exhausted it returns search links instead of playable videos.
- Preview deployments are behind Vercel Authentication.

Built by Aryan Aligeti.
