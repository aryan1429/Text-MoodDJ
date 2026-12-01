/**
 * Request middleware shared by the route handlers.
 *
 *   const rl = await rateLimit(req, store, POLICIES.analyze);
 *   if (rl.blocked) return rl.blocked;          // 429 + Retry-After + RateLimit-* headers
 *   ...
 *   return json(body, 200, rl.headers);         // RateLimit-* headers on success too
 */
import { hashKey } from './cache.js';
import { clientIp, errorResponse } from './http.js';
import { rateLimitHeaders, type RateLimitPolicy } from './rateLimit.js';
import type { Store } from './store/index.js';

export type RateLimitOutcome = { blocked: Response | null; headers: Record<string, string> };

export async function rateLimit(req: Request, store: Store, policy: RateLimitPolicy): Promise<RateLimitOutcome> {
  const result = await store.hitRateLimit(policy, hashKey(clientIp(req)));
  const headers = rateLimitHeaders(result, policy);
  if (result.ok) return { blocked: null, headers };
  return {
    blocked: errorResponse(
      429,
      policy.message(result.retryAfterS),
      { error: 'rate_limited', retry_after_s: result.retryAfterS, limit: policy.limit, window_s: Math.round(policy.windowMs / 1000) },
      headers,
    ),
    headers,
  };
}

/** True when the client asked for server-sent events. */
export function wantsEventStream(req: Request): boolean {
  return (req.headers.get('accept') ?? '').toLowerCase().includes('text/event-stream');
}

const HOST_RE = /^[A-Za-z0-9.-]+(?::\d{1,5})?$/;

/**
 * The public origin of this deployment, for absolute share / OG URLs. Uses the
 * forwarded host Vercel sets; anything malformed falls back to the request URL.
 */
export function publicOrigin(req: Request): string {
  const url = new URL(req.url);
  const host = (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '').split(',')[0].trim();
  const protoHeader = (req.headers.get('x-forwarded-proto') ?? '').split(',')[0].trim().toLowerCase();
  const proto = protoHeader === 'http' || protoHeader === 'https' ? protoHeader : url.protocol.replace(':', '');
  if (host && HOST_RE.test(host)) return `${proto}://${host}`;
  return url.origin;
}

/** Last path segment, or the `id` query parameter (Vercel passes dynamic segments both ways). */
export function routeParam(req: Request, name = 'id'): string {
  const url = new URL(req.url);
  const q = url.searchParams.get(name);
  if (q) return q.trim();
  const seg = url.pathname.replace(/\/+$/, '').split('/').pop() ?? '';
  try {
    return decodeURIComponent(seg).trim();
  } catch {
    return '';
  }
}
