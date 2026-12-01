/**
 * Dev-only Vite plugin: serves the Vercel functions in ./api during `vite dev`
 * so `npm run dev` works without the Vercel CLI. Each `api/<name>.ts` exports
 * Web-standard handlers (GET/POST(req: Request) => Response), exactly as on
 * Vercel. Routing mirrors Vercel's file-system routes:
 *   /api/health          -> api/health.ts
 *   /api/mixes           -> api/mixes/index.ts
 *   /api/mixes/abc123    -> api/mixes/[id].ts  (?id=abc123 is added)
 *   /mix/abc123          -> api/mix.ts handleMixPage() with Vite's index.html
 * Responses are streamed (server-sent events work). Server-only env vars
 * (GROQ_*, MONGODB_*, LEGACY_*) are read from .env files into process.env and
 * never exposed to the client bundle.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { loadEnv, type Plugin, type ViteDevServer } from 'vite';

const SERVER_ENV_PREFIXES = ['GROQ_', 'MONGODB_', 'LEGACY_'];
const SEGMENT = /^[A-Za-z0-9_-]+$/;

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks);
}

type Resolved = { file: string; params: Record<string, string> };

/** Resolves /api/<a>/<b> to a handler file, Vercel style (exact, index, then one [param] file per directory). */
export function resolveApiRoute(apiDir: string, segments: string[]): Resolved | null {
  if (segments.length === 0 || segments.some((s) => !s || s.startsWith('_') || s.startsWith('.'))) return null;
  let dir = apiDir;
  const params: Record<string, string> = {};
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const last = i === segments.length - 1;
    if (last) {
      const exact = path.join(dir, `${seg}.ts`);
      if (SEGMENT.test(seg) && existsSync(exact)) return { file: exact, params };
      const index = path.join(dir, seg, 'index.ts');
      if (SEGMENT.test(seg) && existsSync(index)) return { file: index, params };
    } else if (SEGMENT.test(seg) && existsSync(path.join(dir, seg))) {
      dir = path.join(dir, seg);
      continue;
    }
    // Dynamic segment: the first [name].ts (last segment) or [name]/ directory.
    const entries = existsSync(dir) ? readdirSync(dir) : [];
    const dyn = entries.find((e) => (last ? /^\[[a-z]+\]\.ts$/i.test(e) : /^\[[a-z]+\]$/i.test(e)));
    if (!dyn) return null;
    params[dyn.replace(/^\[|\](\.ts)?$/g, '')] = seg;
    if (last) return { file: path.join(dir, dyn), params };
    dir = path.join(dir, dyn);
  }
  return null;
}

function toRequest(req: IncomingMessage, url: URL, body: Buffer | undefined): Request {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (k.startsWith(':')) continue;
    if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
    else if (v !== undefined) headers.set(k, v);
  }
  if (!headers.has('x-forwarded-for') && req.socket.remoteAddress) headers.set('x-forwarded-for', req.socket.remoteAddress);
  const controller = new AbortController();
  req.on('close', () => controller.abort());
  return new Request(url, {
    method: req.method,
    headers,
    body: body && body.length ? new Uint8Array(body) : undefined,
    signal: controller.signal,
  });
}

async function sendResponse(res: ServerResponse, response: Response) {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  if (!response.body) return void res.end();
  res.flushHeaders();
  const reader = response.body.getReader();
  res.on('close', () => void reader.cancel().catch(() => {}));
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    res.write(Buffer.from(value));
  }
  res.end();
}

export function apiDevPlugin(): Plugin {
  let server: ViteDevServer;
  return {
    name: 'text-mood-dj:api-dev',
    apply: 'serve',
    configResolved(config) {
      const env = loadEnv(config.mode, config.root, SERVER_ENV_PREFIXES);
      for (const [k, v] of Object.entries(env)) if (process.env[k] === undefined) process.env[k] = v;
    },
    configureServer(s) {
      server = s;
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
        const sendError = (status: number, detail: string) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ detail }));
        };
        const method = (req.method ?? 'GET').toUpperCase();

        try {
          // Shared mix pages: the real handler, fed Vite's transformed index.html.
          const mix = /^\/mix\/([^/]+)\/?$/.exec(url.pathname);
          if (mix && method === 'GET') {
            url.searchParams.set('id', decodeURIComponent(mix[1]));
            const mod = (await server.ssrLoadModule(path.resolve(server.config.root, 'api', 'mix.ts'))) as {
              handleMixPage: (r: Request, t: string | null) => Promise<Response>;
            };
            const raw = readFileSync(path.resolve(server.config.root, 'index.html'), 'utf8');
            const template = await server.transformIndexHtml(url.pathname, raw);
            return await sendResponse(res, await mod.handleMixPage(toRequest(req, url, undefined), template));
          }

          if (!url.pathname.startsWith('/api/')) return next();
          const segments = url.pathname.slice('/api/'.length).replace(/\/+$/, '').split('/');
          const route = resolveApiRoute(path.resolve(server.config.root, 'api'), segments);
          if (!route) return sendError(404, 'Not found');
          for (const [k, v] of Object.entries(route.params)) url.searchParams.set(k, v);

          const mod = (await server.ssrLoadModule(route.file)) as Record<string, unknown>;
          const handler = mod[method];
          if (typeof handler !== 'function') return sendError(405, 'Method not allowed');
          const body = method === 'GET' || method === 'HEAD' ? undefined : await readBody(req);
          const response = await (handler as (r: Request) => Response | Promise<Response>)(toRequest(req, url, body));
          await sendResponse(res, response);
        } catch (err) {
          if (err instanceof Error) server.ssrFixStacktrace(err);
          server.config.logger.error(`[api] ${url.pathname} failed: ${err instanceof Error ? err.message : String(err)}`);
          if (!res.headersSent) sendError(500, 'Internal error in the dev API handler.');
          else res.end();
        }
      });
    },
  };
}
