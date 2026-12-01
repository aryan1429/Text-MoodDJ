# Text Mood DJ: Roadmap

Status as of 2026-12-02, branch `feat/ui-backend-overhaul` (not merged to `main` yet). Production
(`text-mood-dj.vercel.app`) still serves the pre-overhaul app until this branch is merged.

## Executive summary

Three milestones turned a keyword demo with a silent failure mode into a typed, tested product: a mood-reactive,
accessible UI (M1), the app's own mood engine with a live in-browser synth and telemetry (M2), and persistence,
shareable mixes, rate limiting and streamed progress (M3). Everything works **without any secret**: the heuristic
engine, stateless share links and in-memory limits are the floor, and Groq + MongoDB raise the ceiling as soon as
their env vars exist.

The biggest remaining risks are not in the code on this branch. They are (1) production still running the old
build, (2) the keyed features (LLM, shared limits, stored mixes) being switched off because the env vars are not
set on Vercel, (3) the matching track still depending on a free Render server that sleeps, and (4) no CI and no
automated check of the deployed preview, which sits behind Vercel Authentication.

## Gaps ranked by impact

Impact = how much a visitor, a reviewer or the operator would notice. Effort: S (< 1 day), M (1-3 days), L (> 3 days).

### Text Mood DJ

| # | Gap | Impact | Effort | Recommended action |
|---|---|---|---|---|
| 1 | **Production is the old build.** Visitors and the portfolio link still get the M0 app (substring matcher, random confidence, no share). | Critical | S | Open the PR for `feat/ui-backend-overhaul`, run the merge checklist in [GITHUB_PLAYBOOK.md](./GITHUB_PLAYBOOK.md), squash-merge, re-check production. |
| 2 | **Keyed mode is off**: `GROQ_API_KEY`, `MONGODB_URI`, `MONGODB_DB` are not set on Vercel. The LLM never answers, share links are long stateless ids with no view counts, and rate limits are per instance only. | High | S | Follow [BACKEND_API.md › Enable Groq and MongoDB](./BACKEND_API.md#enable-groq-and-mongodb-on-vercel); verify `/api/health` reports `llm: true`, `storage: "mongo"`. |
| 3 | **Track lookup depends on the legacy Render free tier** (30-60 s cold start; when YouTube quota runs out it returns search-URL fallbacks with no embed, as seen during M3 QA). The live synth hides most of the wait, but "Play here" is often missing. | High | M | Move track lookup into a Vercel function: YouTube Data API search per mood (key as an env var), cached per mood for 24 h in the existing cache collection, with a curated per-mood JSON list as the keyless fallback. Then retire the Render service. |
| 4 | **No CI, no automated preview check.** Typecheck, lint, 142 tests and the build only run locally; previews are behind Vercel Authentication, so `/mix/:id`, `/api/og` and SSE on the real platform were verified by build logs and local runs, not by requests. | High | S | GitHub Actions: `npm ci && npm run typecheck && npm run lint && npm test && npm run build` on every push. Add a Protection Bypass for Automation secret and a smoke job that curls `/api/health`, `/api/mixes`, `/mix/:id` (tags present) and `/api/og` (PNG) on the preview URL. |
| 5 | **Share-link hardening.** Stored ids are 48-bit nanoids; mixes cannot be revoked or expire; stateless links embed the shared text in the URL (only when the sharer ticks "Include my words"). The portfolio standard asks for ≥ 128-bit, revocable, expirable links. | Medium | M | Return an owner token on create (kept in Recent mixes) and add `DELETE /api/mixes/:id`; optional `expiresAt` with a TTL index; 22-character ids when stored. For stateless links, keep text opt-in and document that they are irrevocable. |
| 6 | **Keyless rate limits are best effort** (per instance). Fine for a demo; not abuse-proof. | Medium | S | Either set `MONGODB_URI` (shared fixed window already implemented) or add an Upstash Redis sliding window behind the same `Store.hitRateLimit` interface. |
| 7 | **Observability.** No error tracking, no structured logs, no latency metrics beyond the in-app telemetry. | Medium | S | Vercel Analytics + Speed Insights, a log line per request (route, status, ms, cache, engine; no text, no IP), and Sentry for the client. |
| 8 | **Bundle weight**: 438 kB JS (140 kB gzip) with zod, axios and the synth in one chunk. | Low-Medium | S | Replace axios with the existing fetch helpers, lazy-load the audio engine on first Play, split the drawer. Target < 100 kB gzip initial. |
| 9 | **Health contract differs from the portfolio standard** (`{ok, version, engines, storage, uptime_s}` vs `{status, version, uptimeS, checks}`), and the portfolio `warmUrl` still points at the Render root. | Low | S | Add the standard fields alongside the current ones (non-breaking) and report `checks.db`. |
| 10 | **Repo hygiene**: the legacy FastAPI `backend/`, `test.html`, `api_test.html`, `render.yaml` and `DEPLOYMENT.md` describe the old architecture. | Low | S | After gap 3, move the legacy service to `legacy/` (or delete it with a tag), and keep one deployment doc. |
| 11 | **Dependency notes**: `@vercel/og` is pinned to 0.11 (1.x needs Node ≥ 22, local dev is Node 20); its optional `sharp` dependency and a dev-only `cross-spawn` show in `npm audit`. | Low | S | Move local dev and the Vercel project to Node 22, upgrade `@vercel/og` to 1.x, re-run the audit. |
| 12 | **No automated accessibility or visual regression checks.** M1-M3 were checked by hand and with headless Chrome scripts at 375 px and 1440 px. | Low | M | Playwright + axe on the main flows (analyze, share, open a mix, drawer) at 375 / 768 / 1440 / 2560. |

### Across the portfolio apps

| # | Gap | Apps | Impact | Recommended action |
|---|---|---|---|---|
| P1 | **Portfolio copy is out of date for Text Mood DJ.** The project card still lists Python / FastAPI, Hugging Face, Redis / SQLite and voice input, and its `warmUrl` and "wakes in 30-60 s" note describe the Render backend. After the merge the analysis is instant and the backend is Vercel Functions. | Portfolio, Text Mood DJ | High | After merging, update `src/data/portfolio.ts`: stack (React 19, TypeScript, Vercel Functions, zod, Web Audio, Groq, MongoDB), highlights (live synth, share links with OG cards, SSE telemetry), `warmUrl: /api/health`, drop the cold-start note. |
| P2 | **Free-tier cold starts** are the common failure: Text Mood DJ (tracks), Expense Tracker and Mr Sarcastic all front a sleeping Render backend. | All three | High | Pattern from this repo: put the latency-critical path on Vercel Functions, show honest "waking" states with elapsed time, keep a local fallback so the core flow works while the old server wakes. |
| P3 | **No shared CI template.** Each repo has tests and lint, none runs them on push. | All | Medium | One reusable GitHub Actions workflow (typecheck, lint, test, build) copied into each repo; required status check on `main`. |
| P4 | **Abuse protection is uneven.** Text Mood DJ now has per-route limits; endpoints that cost money elsewhere (LLM chat, auth) need the same 429 + Retry-After contract. | Mr Sarcastic, Expense Tracker | Medium | Reuse the policy table and sliding-window limiter from `frontend/api/_lib/rateLimit.ts` (it has no app-specific code). |
| P5 | **Share / export.** The standard asks for JSON + one human format and revocable share links where users create data. Text Mood DJ has JSON export and share links (revocation pending, gap 5); Expense Tracker has neither. | Expense Tracker, Text Mood DJ | Medium | CSV / JSON export of expenses; Text Mood DJ: a Markdown "mix card" export next to JSON. |

## Milestones (this branch)

All work is on `feat/ui-backend-overhaul`, pushed to `origin`; every push builds a Vercel preview. Commit hashes
below are from `git log --oneline main..feat/ui-backend-overhaul`.

| Milestone | Scope | Commits |
|---|---|---|
| **M1: UI redesign** | UI audit, design system (tokens, mood accents with AA contrast, motion, components), mood-reactive deck, explicit request states (analyzing / waking / error with Retry), keyboard shortcuts, reduced motion, 375 px..ultrawide | `368f219` docs(ui): add UI audit and design system spec · `e0d8290` feat(ui): mood-reactive deck redesign with clear states and a11y |
| **M2: mood engine, live mix, telemetry** | Vercel Functions in `frontend/api` (`/api/analyze-mood`, `/api/track`, `/api/health`), Groq LLM with zod repair + deterministic lexicon engine, shared schemas, Web Audio synth deck (fader, knobs, BPM), visualizer, telemetry panel, modern `vercel.json`, 99 tests | `f5f1321` feat(m2): mood engine API, procedural audio deck and live telemetry |
| **M3: persistence, sharing, rate limits** | Storage adapter (MongoStore / StatelessStore), `/api/mixes`, `/mix/:id` with OG tags, `/api/og` cards, analysis cache (7 d TTL), rate-limit middleware with 429 copy, SSE stages, Share / Export / Recent mixes / Shared banner + Remix, 142 tests, these docs | `2aaf0bb` feat(m3): shareable mixes, persistence adapter, rate limits and SSE stages · fix(api): split browser and CDN cache headers, tag 429 bodies · docs(m3): backend API reference, roadmap, GitHub playbook and README (hashes in `git log`) |

## Next milestones

| Milestone | Contents | Exit criteria |
|---|---|---|
| **M4: ship** (gaps 1, 2, 4, P1) | PR + merge, env vars on Vercel, CI workflow, preview smoke job with a bypass secret, portfolio card update | Production `/api/health` shows `llm: true` and `storage: "mongo"`; CI required on `main`; a shared link unfurls with its OG card in Slack / X / iMessage |
| **M5: own the tracks** (gaps 3, 10) | Track lookup as a Vercel function with caching and a curated fallback; retire the Render service | No request in the app depends on Render; "Play here" available for every mood |
| **M6: harden** (gaps 5, 6, 7, 8, 9, 12) | Revocable / expiring links, shared limiter in every mode, observability, bundle split, health contract, Playwright + axe | Standard checklist in GITHUB_PLAYBOOK ticked |
