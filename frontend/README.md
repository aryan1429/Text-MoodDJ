# Text Mood DJ: frontend + API

This folder is the deployed app (Vercel project `text-mood-dj`, Root Directory `frontend/`): the React 19 + Vite
SPA in `src/`, the Vercel Functions in `api/`, and the zod schemas and logic both share in `shared/`.

```bash
npm ci
npm run dev         # SPA + functions on http://localhost:5173
npm run typecheck   # tsc -b
npm run lint
npm test            # vitest
npm run build
```

See the repository [README](../README.md) for features and architecture, and
[docs/BACKEND_API.md](../docs/BACKEND_API.md) for routes, schemas, storage modes and environment variables.
