/**
 * Dev-only Vite plugin: serves the Vercel functions in ./api during `vite dev`
 * so `npm run dev` works without the Vercel CLI. Each `api/<name>.ts` exports
 * Web-standard handlers (GET/POST(req: Request) => Response), exactly as on
 * Vercel. Server-only env vars (GROQ_*, MONGODB_*, LEGACY_*) are read from
 * .env files into process.env and never exposed to the client bundle.
 */
import { existsSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { loadEnv, type Plugin } from 'vite';

const SERVER_ENV_PREFIXES = ['GROQ_', 'MONGODB_', 'LEGACY_'];

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks);
}

export function apiDevPlugin(): Plugin {
  return {
    name: 'text-mood-dj:api-dev',
    apply: 'serve',
    configResolved(config) {
      const env = loadEnv(config.mode, config.root, SERVER_ENV_PREFIXES);
      for (const [k, v] of Object.entries(env)) if (process.env[k] === undefined) process.env[k] = v;
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        let pathname = url.pathname;
        const mix = /^\/mix\/([^/]+)\/?$/.exec(pathname);
        if (mix) {
          pathname = '/api/mix';
          url.searchParams.set('id', decodeURIComponent(mix[1]));
        }
        if (!pathname.startsWith('/api/')) return next();

        const send = (status: number, detail: string) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ detail }));
        };
        const name = pathname.slice('/api/'.length).replace(/\/+$/, '');
        const file = path.resolve(server.config.root, 'api', `${name}.ts`);
        if (!/^[a-z0-9-]+$/.test(name) || !existsSync(file)) return send(404, 'Not found');

        try {
          const mod = (await server.ssrLoadModule(file)) as Record<string, unknown>;
          const method = (req.method ?? 'GET').toUpperCase();
          const handler = mod[method];
          if (typeof handler !== 'function') return send(405, 'Method not allowed');

          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
            else if (v !== undefined) headers.set(k, v);
          }
          if (!headers.has('x-forwarded-for') && req.socket.remoteAddress) {
            headers.set('x-forwarded-for', req.socket.remoteAddress);
          }
          const body = method === 'GET' || method === 'HEAD' ? undefined : await readBody(req);
          const request = new Request(new URL(`${pathname}${url.search}`, `http://${req.headers.host ?? 'localhost'}`), {
            method,
            headers,
            body: body && body.length ? new Uint8Array(body) : undefined,
          });

          const response = (await (handler as (r: Request) => Response | Promise<Response>)(request)) as Response;
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          if (err instanceof Error) server.ssrFixStacktrace(err);
          server.config.logger.error(`[api] ${name} failed: ${err instanceof Error ? err.message : String(err)}`);
          send(500, 'Internal error in the dev API handler.');
        }
      });
    },
  };
}
