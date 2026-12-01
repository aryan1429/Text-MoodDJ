/**
 * GET /api/mixes/:id  -> { id, mix: MixState, views, storage }
 *
 *   400  malformed or damaged id (stateless ids are validated on decode)
 *   404  no such stored mix (or a stored id on a deployment without Mongo)
 *   503  the mix database is unreachable (stored ids only)
 *
 * Stateless ids are immutable, so their responses are cacheable at the edge
 * (CDN-Cache-Control); stored mixes carry a view count and are never cached.
 */
import { GetMixResponseSchema, MIX_ID_MAX_LENGTH } from '../../shared/mix.js';
import { getConfig } from '../_lib/env.js';
import { errorResponse, json, methodNotAllowed } from '../_lib/http.js';
import { rateLimit, routeParam } from '../_lib/middleware.js';
import { POLICIES } from '../_lib/rateLimit.js';
import { getStore } from '../_lib/store/index.js';

export async function GET(req: Request): Promise<Response> {
  const store = getStore(getConfig());
  const rl = await rateLimit(req, store, POLICIES.read);
  if (rl.blocked) return rl.blocked;

  const id = routeParam(req, 'id');
  if (!id || id.length > MIX_ID_MAX_LENGTH) return errorResponse(400, 'That is not a valid mix id.', {}, rl.headers);

  const result = await store.getMix(id, { countView: true });
  switch (result.status) {
    case 'ok': {
      const body = GetMixResponseSchema.parse({ id, mix: result.state, views: result.views, storage: result.storage });
      // Browsers: Cache-Control; Vercel's CDN: CDN-Cache-Control (no stale-while-revalidate for browsers).
      const cache: Record<string, string> =
        result.storage === 'stateless'
          ? { 'cache-control': 'public, max-age=3600, immutable', 'cdn-cache-control': 'public, max-age=31536000, immutable' }
          : { 'cache-control': 'no-store' };
      return json(body, 200, { ...rl.headers, ...cache });
    }
    case 'invalid':
      return errorResponse(400, result.detail, {}, rl.headers);
    case 'not-found':
      return errorResponse(404, result.detail, {}, rl.headers);
    case 'unavailable':
      return errorResponse(503, result.detail, { retry_after_s: 30 }, { ...rl.headers, 'retry-after': '30' });
  }
}

export function POST(): Response {
  return methodNotAllowed('GET');
}
