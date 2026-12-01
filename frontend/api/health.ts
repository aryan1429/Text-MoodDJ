/**
 * GET /api/health -> HealthResponse (shared/schema.ts)
 * Reports which engines are configured; never returns secret values.
 */
import { APP_VERSION } from '../shared/constants.js';
import { HealthResponseSchema, type HealthResponse } from '../shared/schema.js';
import { getConfig } from './_lib/env.js';
import { json, methodNotAllowed } from './_lib/http.js';

export function GET(): Response {
  const config = getConfig();
  const sha = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7);
  const payload: HealthResponse = {
    ok: true,
    version: sha ? `${APP_VERSION}+${sha}` : APP_VERSION,
    engines: { llm: !!config.groqKey, heuristic: true },
    storage: config.mongoConfigured ? 'mongo' : 'stateless',
    uptime_s: Math.max(0, Math.round(process.uptime())),
  };
  return json(HealthResponseSchema.parse(payload));
}

export function POST(): Response {
  return methodNotAllowed('GET');
}
