/**
 * GET /mix/:id  (vercel.json rewrites it to /api/mix?id=:id)
 *
 * Serves the built SPA (dist/index.html, bundled into this function with
 * `includeFiles`) with a per-mix <title>, description and Open Graph /
 * Twitter tags, so a shared link unfurls with its own card, plus the mix as
 * inert JSON for the SPA to hydrate from.
 *
 * Missing, damaged or unreachable mixes still get the app (status 404 / 400 /
 * 503) with the generic tags; the SPA then shows a friendly "mix not found"
 * banner. If the template itself cannot be loaded, it redirects to /?mix=:id,
 * which the SPA also understands.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { MIX_ID_MAX_LENGTH } from '../shared/mix.js';
import { getConfig } from './_lib/env.js';
import { methodNotAllowed } from './_lib/http.js';
import { publicOrigin, rateLimit, routeParam } from './_lib/middleware.js';
import { renderMixErrorHtml, renderMixHtml } from './_lib/mixPage.js';
import { POLICIES } from './_lib/rateLimit.js';
import { getStore } from './_lib/store/index.js';

let templateCache: string | null = null;

const isAppShell = (html: string) => html.includes('</head>') && html.includes('id="root"');

/**
 * Under `vercel dev` VERCEL_URL is the local listen address (localhost:PORT).
 * dist/ is then absent or a stale build whose hashed assets the dev server
 * does not serve, so the template is Vite's live index.html instead.
 */
export function localDevHost(env: NodeJS.ProcessEnv = process.env): string | null {
  const host = env.VERCEL_URL ?? '';
  return /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host) ? host : null;
}

async function loadTemplate(): Promise<string | null> {
  if (templateCache) return templateCache;
  const devHost = localDevHost();
  if (devHost) {
    try {
      const res = await fetch(`http://${devHost}/`, { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(5_000) });
      const html = res.ok ? await res.text() : '';
      return isAppShell(html) ? html : null; // not cached: Vite's HTML changes as you edit
    } catch {
      return null;
    }
  }
  const candidates = [path.join(process.cwd(), 'dist', 'index.html'), path.join(process.cwd(), 'frontend', 'dist', 'index.html')];
  for (const file of candidates) {
    try {
      const html = await readFile(file, 'utf8');
      if (html.includes('</head>')) return (templateCache = html);
    } catch {
      // try the next location
    }
  }
  // Last resort: the static copy on this very deployment. Only the
  // platform-provided deployment host is used (never a request header), and no
  // visitor cookies are forwarded.
  const deploymentHost = process.env.VERCEL_URL;
  if (!deploymentHost || !/^[A-Za-z0-9.-]+$/.test(deploymentHost)) return null;
  try {
    const res = await fetch(`https://${deploymentHost}/index.html`, {
      headers: { accept: 'text/html' },
      redirect: 'manual',
      signal: AbortSignal.timeout(3_000),
    });
    if (res.ok) {
      const html = await res.text();
      if (isAppShell(html)) return (templateCache = html);
    }
  } catch {
    // fall through
  }
  return null;
}

export async function GET(req: Request): Promise<Response> {
  return handleMixPage(req, await loadTemplate());
}

/** The page logic with the template injected (the dev server passes its transformed index.html). */
export async function handleMixPage(req: Request, template: string | null): Promise<Response> {
  const id = routeParam(req, 'id');
  const fallback = () =>
    new Response(null, {
      status: 302,
      headers: { location: `/?mix=${encodeURIComponent(id.slice(0, MIX_ID_MAX_LENGTH))}`, 'cache-control': 'no-store' },
    });

  if (!template) return fallback();

  const html = (body: string, status: number, cache: string, cdn?: string) =>
    new Response(body, {
      status,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': cache,
        ...(cdn ? { 'cdn-cache-control': cdn } : {}),
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'strict-origin-when-cross-origin',
      },
    });

  const store = getStore(getConfig());
  const rl = await rateLimit(req, store, POLICIES.read);
  // Rate-limited or bad ids still get the app shell (it explains the problem).
  if (rl.blocked) return html(template, 429, 'no-store');
  if (!id || id.length > MIX_ID_MAX_LENGTH) {
    return html(renderMixErrorHtml(template, id, 400, 'That is not a valid mix id.'), 400, 'no-store');
  }

  const result = await store.getMix(id, { countView: true });
  if (result.status !== 'ok') {
    // 400 / 404 are final, so the reason travels with the page; 503 lets the SPA retry.
    if (result.status === 'unavailable') return html(template, 503, 'no-store');
    const status = result.status === 'invalid' ? 400 : 404;
    return html(renderMixErrorHtml(template, id, status, result.detail), status, 'no-store');
  }
  try {
    const body = renderMixHtml(template, { id, mix: result.state, views: result.views, storage: result.storage }, publicOrigin(req));
    // Stateless ids never change: the CDN may keep the page (browsers revalidate, so a redeploy's
    // new asset hashes win). Stored mixes count views, so their page is never cached.
    return result.storage === 'stateless'
      ? html(body, 200, 'public, max-age=0, must-revalidate', 'public, max-age=86400, stale-while-revalidate=604800')
      : html(body, 200, 'no-store');
  } catch {
    return fallback();
  }
}

export function POST(): Response {
  return methodNotAllowed('GET');
}
