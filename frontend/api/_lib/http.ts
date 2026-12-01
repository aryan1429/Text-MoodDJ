/** Small helpers for Web-standard (Request -> Response) Vercel functions. */

const BASE_HEADERS: Record<string, string> = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...BASE_HEADERS, ...headers } });
}

export function errorResponse(status: number, detail: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return json({ detail, ...extra }, status, headers);
}

export function methodNotAllowed(allow: string): Response {
  return errorResponse(405, 'Method not allowed', {}, { allow });
}

/** First hop of x-forwarded-for (set by Vercel's edge), else x-real-ip, else "unknown". */
export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

export class BodyError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'BodyError';
  }
}

/** Reads a JSON body with a size cap. Throws BodyError (400/413/415). */
export async function readJson(req: Request, maxBytes = 16_384): Promise<unknown> {
  const type = req.headers.get('content-type') ?? '';
  if (type && !type.toLowerCase().includes('application/json')) {
    throw new BodyError(415, 'Send JSON (content-type: application/json).');
  }
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > maxBytes) throw new BodyError(413, 'Request body is too large.');
  const raw = await req.text();
  if (new TextEncoder().encode(raw).length > maxBytes) throw new BodyError(413, 'Request body is too large.');
  if (!raw.trim()) throw new BodyError(400, 'Request body is empty.');
  try {
    return JSON.parse(raw);
  } catch {
    throw new BodyError(400, 'Request body is not valid JSON.');
  }
}

/** Resolves with the promise, or rejects with a TimeoutError after `ms`, aborting `controller`. */
export class TimeoutError extends Error {
  constructor(message = 'Timed out') {
    super(message);
    this.name = 'TimeoutError';
  }
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  ms: number,
  parentSignal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  const onAbort = () => controller.abort(parentSignal?.reason);
  if (parentSignal) {
    if (parentSignal.aborted) controller.abort(parentSignal.reason);
    else parentSignal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(new TimeoutError()), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (controller.signal.reason instanceof TimeoutError) throw controller.signal.reason;
    throw err;
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onAbort);
  }
}
