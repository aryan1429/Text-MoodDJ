/**
 * POST /api/mixes  { text?, analysis, track?, controls? }  -> { id, url, storage }
 *
 * Saves a shareable mix. With MONGODB_URI the mix is stored under a short
 * nanoid(8) id; without it (or while the database is unreachable) the id is a
 * stateless, compressed encoding of the mix itself. Either way the link is
 * /mix/:id on this origin.
 *
 * Rate limit: 30 mixes per hour per IP (429 + Retry-After).
 */
import { CreateMixRequestSchema, CreateMixResponseSchema, mixStateFromRequest } from '../../shared/mix.js';
import { getConfig } from '../_lib/env.js';
import { BodyError, errorResponse, json, methodNotAllowed, readJson } from '../_lib/http.js';
import { publicOrigin, rateLimit } from '../_lib/middleware.js';
import { POLICIES } from '../_lib/rateLimit.js';
import { getStore } from '../_lib/store/index.js';

export async function POST(req: Request): Promise<Response> {
  const store = getStore(getConfig());
  const rl = await rateLimit(req, store, POLICIES.mixCreate);
  if (rl.blocked) return rl.blocked;

  let body: unknown;
  try {
    body = await readJson(req, 32_768);
  } catch (err) {
    if (err instanceof BodyError) return errorResponse(err.status, err.message, {}, rl.headers);
    return errorResponse(400, 'Could not read the request body.', {}, rl.headers);
  }
  const parsed = CreateMixRequestSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? ` (${issue.path.join('.')})` : '';
    return errorResponse(400, `${issue?.message ?? 'Invalid mix.'}${where}`, {}, rl.headers);
  }

  const state = mixStateFromRequest(parsed.data);
  const { id, storage } = await store.createMix(state);
  const payload = CreateMixResponseSchema.parse({ id, url: `${publicOrigin(req)}/mix/${id}`, storage });
  return json(payload, 201, { ...rl.headers, location: `/api/mixes/${id}` });
}

export function GET(): Response {
  return methodNotAllowed('POST');
}
