# GitHub playbook

How changes move from a branch to production for Text Mood DJ, with the commands actually used for the UI and
backend overhaul, and a checklist you can reuse in any repo. It follows the portfolio engineering standard
(Conventional Commits, one branch per change, preview before merge).

Repository: `github.com/aryan1429/Text-MoodDJ` · default branch `main` (production) · Vercel project
`text-mood-dj`, Root Directory `frontend/`, Git integration on (every push builds a preview, `main` builds
production).

## 1. Branch setup

```bash
git switch main
git pull --ff-only origin main
git switch -c feat/ui-backend-overhaul        # one branch for the M1-M3 overhaul
git push -u origin feat/ui-backend-overhaul   # first push sets upstream and creates the first preview
```

Branch names: `feat/<topic>`, `fix/<topic>`, `docs/<topic>`, `refactor/<topic>`, `chore/<topic>`, `perf/<topic>`.
Keep them short-lived; rebase on `main` before opening the PR:

```bash
git fetch origin
git rebase origin/main
git push --force-with-lease
```

## 2. Conventional Commits

```
<type>(<scope>): <imperative summary, at most 72 characters>

<why and what changed, wrapped at about 80 columns; bullets are fine>

Co-Authored-By: <name> <email>        (when a pair / assistant contributed)
```

Types: `feat`, `fix`, `perf`, `refactor`, `style`, `docs`, `test`, `build`, `ci`, `chore`. Each commit builds and
passes tests on its own. Never commit `.env*`, `.vercel/`, `dist/` or credentials, and read `git diff --staged`
before every commit.

### Commits on `feat/ui-backend-overhaul`

| Milestone | Commit | Subject |
|---|---|---|
| M1 | `368f219` | `docs(ui): add UI audit and design system spec for Text Mood DJ` |
| M1 | `e0d8290` | `feat(ui): mood-reactive deck redesign with clear states and a11y` |
| M2 | `f5f1321` | `feat(m2): mood engine API, procedural audio deck and live telemetry` |
| M3 | `2aaf0bb` | `feat(m3): shareable mixes, persistence adapter, rate limits and SSE stages` |
| M3 | (next) | `fix(api): split browser and CDN cache headers, tag 429 bodies` |
| M3 | (next) | `docs(m3): backend API reference, roadmap, GitHub playbook and README` |

### Commands per milestone

M1 and M2 were committed before this playbook existed; the commands below reproduce those commits (same paths,
same subjects). The M3 commands are the ones that were run.

**M1: UI audit, design system and redesign**

```bash
git add docs/UI_AUDIT.md docs/DESIGN_SYSTEM.md
git commit -m "docs(ui): add UI audit and design system spec for Text Mood DJ"

git add .gitignore frontend/src frontend/public frontend/index.html frontend/tailwind.config.js \
        frontend/package.json frontend/package-lock.json
git commit -m "feat(ui): mood-reactive deck redesign with clear states and a11y"
git push
```

**M2: mood engine API, audio deck, telemetry**

```bash
git add .gitignore docs/DESIGN_SYSTEM.md frontend/.env.example frontend/.gitignore \
        frontend/api frontend/shared frontend/src frontend/dev frontend/tests frontend/index.html \
        frontend/package.json frontend/package-lock.json frontend/vercel.json frontend/tailwind.config.js \
        frontend/tsconfig.json frontend/tsconfig.app.json frontend/tsconfig.node.json \
        frontend/vite.config.ts frontend/vitest.config.ts
git commit -F msg-m2.txt     # subject + bullet body, see `git show f5f1321`
git push
```

**M3: persistence, sharing, rate limits, SSE (as run)**

```bash
cd frontend
npx tsc -b && npx eslint . && npx vitest run && npm run build     # all green before committing
cd ..
git add frontend/api frontend/shared frontend/src frontend/tests frontend/dev \
        frontend/package.json frontend/package-lock.json frontend/vercel.json frontend/tsconfig.app.json
git status --short          # nothing unexpected staged; .vercel/ and dist/ stay ignored
git commit -F - <<'EOF'
feat(m3): shareable mixes, persistence adapter, rate limits and SSE stages

- Storage adapter (frontend/api/_lib/store): MongoStore when MONGODB_URI is set ... StatelessStore otherwise ...
- POST /api/mixes and GET /api/mixes/[id]; /mix/:id page function ...; /api/og ...
- Analysis cache keyed by sha256(engine version + canonical text) ...
- Rate-limit middleware ...
- POST /api/analyze-mood streams received, cache-hit|analyzing, validated, track, done ...
- Client: staged telemetry trail, Share mix, Export JSON, /mix/:id hydration, Recent mixes drawer ...
- Tests: codec, rate limiters, cache key, schemas, SSE parser, mix page escaping, routes, Mongo store, reducer.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
git push origin feat/ui-backend-overhaul

# follow-ups: cache headers aligned with the portfolio standard, then the docs
git add frontend/api
git commit -F - <<'EOF'            # fix(api): split browser and CDN cache headers, tag 429 bodies
git add README.md docs/BACKEND_API.md docs/ROADMAP.md docs/GITHUB_PLAYBOOK.md docs/DESIGN_SYSTEM.md \
        frontend/README.md frontend/.env.example
git commit -F - <<'EOF'            # docs(m3): backend API reference, roadmap, GitHub playbook and README
git push origin feat/ui-backend-overhaul
```

(Full message bodies: `git log --format=%B -3`.)

## 3. Preview check (every push)

1. Wait for the preview: `vercel ls text-mood-dj` (from `frontend/`, after `vercel link --yes --project text-mood-dj`)
   or the GitHub commit status. `vercel inspect <preview-url>` lists the functions that were built; for M3 it shows
   `api/analyze-mood`, `api/health`, `api/track`, `api/mix`, `api/og`, `api/mixes/index`, `api/mixes/[id]`.
   `vercel inspect <preview-url> --logs` shows the build log.
2. Previews are behind **Vercel Authentication**. Open the branch alias
   (`text-mood-dj-git-feat-ui-backen-…-aryans-projects-c4f67d44.vercel.app`) in a browser where you are signed in
   to Vercel. For scripted checks, create a Protection Bypass for Automation secret (Project → Settings →
   Deployment Protection) and send it as the `x-vercel-protection-bypass` header.
3. Smoke test:

   ```bash
   P=https://<preview>; H="x-vercel-protection-bypass: $BYPASS"
   curl -s -H "$H" $P/api/health
   curl -sN -H "$H" -H 'accept: text/event-stream' -H 'content-type: application/json' \
        -d '{"text":"so happy today!!"}' $P/api/analyze-mood          # received … done
   ID=$(curl -s -H "$H" -H 'content-type: application/json' \
        -d "{\"analysis\": $(curl -s -H "$H" -H 'content-type: application/json' -d '{"text":"calm"}' $P/api/analyze-mood)}" \
        $P/api/mixes | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')
   curl -s -H "$H" $P/mix/$ID | grep -E 'og:(title|image)'
   curl -s -H "$H" -o card.png -w '%{http_code} %{content_type}\n' "$P/api/og?id=$ID"   # 200 image/png
   ```

4. In the browser: analyze, Share mix, open the link in a private window, Remix, Recent mixes drawer, Export JSON.
   Check the console, 375 px (no horizontal scroll), keyboard-only, and reduced motion.

## 4. Merge checklist

- [ ] `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` green (in `frontend/`)
- [ ] Preview smoke test above passes; no console errors
- [ ] PR description: what and why, screenshots at 375 and 1440, how it was verified, risks, rollback
- [ ] Env vars needed by the change exist in the **production** environment (or the change works without them)
- [ ] Squash-merge with a Conventional title (`feat: UI and backend overhaul (M1-M3)`), delete the branch
- [ ] After the production deploy: re-check `https://text-mood-dj.vercel.app/api/health` and one share link; if
      anything regressed, `vercel rollback` (or revert the merge) first and fix after

```bash
gh pr create --base main --head feat/ui-backend-overhaul \
  --title "feat: UI and backend overhaul (M1-M3)" --body-file pr-body.md
gh pr merge --squash --delete-branch      # after review and the checklist above
```

## 5. Reusable per-repo checklist

Copy into a repo's README or PR template.

```markdown
### Portfolio-ready checklist
**Branch & commits**
- [ ] Work on `feat|fix|docs/<topic>`; Conventional Commits; each commit builds and passes tests
- [ ] `git diff --staged` reviewed; no `.env*`, build output, `.vercel/` or credentials staged
**Design & UX**
- [ ] Colours, fonts and easings come from tokens; mood/state colours from one map
- [ ] 375 / 768 / 1440 / 2560: no horizontal overflow, nothing clipped
- [ ] Reduced motion: final states shown, no information lost
**Accessibility**
- [ ] Text contrast ≥ 4.5:1, targets ≥ 44 px, visible focus ring
- [ ] Keyboard-only pass; dialogs trap and restore focus; one polite live region for status changes
**Backend**
- [ ] `GET /api/health` → 200 JSON quickly, no secrets
- [ ] Every route that costs money or writes data is rate-limited (429 + Retry-After + friendly copy)
- [ ] Caching headers chosen on purpose (`CDN-Cache-Control` for the CDN, `Cache-Control` for browsers, or `no-store`)
- [ ] Works without optional secrets (keyless mode) and upgrades when they are set
- [ ] Export (JSON + one human format) and share links where users create data
**Security**
- [ ] `.env*` ignored, `.env.example` committed; nothing secret in `VITE_*` / `NEXT_PUBLIC_*`
- [ ] Untrusted input validated with schemas at the boundary; HTML output escaped
- [ ] `gitleaks detect` clean; CORS limited to real origins
**Delivery**
- [ ] README: what it is, live link, architecture, how to run, env table, known limits
- [ ] typecheck, lint, tests and build pass; preview checked before merge
- [ ] Live URL and health URL up to date in the portfolio
```
