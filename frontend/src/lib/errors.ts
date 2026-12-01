import { isAxiosError } from 'axios';
import { HttpError, NetworkError, ResponseShapeError } from '../api';

export type UiErrorKind = 'network' | 'timeout' | 'empty' | 'rate' | 'server' | 'unknown';

export type UiError = {
  kind: UiErrorKind;
  title: string;
  body: string;
  status?: number;
};

export class ClientTimeoutError extends Error {
  constructor() {
    super('Client timeout');
    this.name = 'ClientTimeoutError';
  }
}

const TIMEOUT: UiError = {
  kind: 'timeout',
  title: 'The DJ is taking too long',
  body: "The mood engine didn't answer in time. Retry usually works.",
};

type HttpFailure = { status: number; data: unknown; retryAfter: unknown };

/** Normalises axios and fetch() (HttpError) failures. undefined: not an HTTP failure. */
export function httpFailure(err: unknown): HttpFailure | 'network' | 'timeout' | undefined {
  if (err instanceof NetworkError) return 'network';
  if (err instanceof HttpError) return { status: err.status, data: err.data, retryAfter: err.retryAfter };
  if (isAxiosError(err)) {
    if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') return 'timeout';
    if (!err.response) return 'network';
    return { status: err.response.status, data: err.response.data, retryAfter: err.response.headers?.['retry-after'] };
  }
  return undefined;
}

/** The server's friendly `detail` text, when it sent one. */
export function serverDetail(data: unknown): string | null {
  const d = (data as { detail?: unknown } | null | undefined)?.detail;
  return typeof d === 'string' && d.trim() ? d : null;
}

export function retryAfterSeconds(f: HttpFailure): number | null {
  const n = Number((f.data as { retry_after_s?: unknown } | null | undefined)?.retry_after_s ?? f.retryAfter);
  return Number.isFinite(n) && n > 0 ? Math.ceil(n) : null;
}

/** Maps an axios / fetch / timeout / schema error to plain-language copy (DESIGN_SYSTEM §6.6). */
export function classifyError(err: unknown): UiError {
  if (err instanceof ClientTimeoutError) return TIMEOUT;
  if (err instanceof ResponseShapeError) {
    return {
      kind: 'server',
      title: 'The DJ sent something odd',
      body: 'The server answered in an unexpected format. Retry in a moment.',
    };
  }
  const f = httpFailure(err);
  if (f === 'timeout') return TIMEOUT;
  if (f === 'network') {
    return { kind: 'network', title: "Can't reach the DJ", body: 'Check your connection, then retry.' };
  }
  if (f) {
    const detail = serverDetail(f.data);
    if (f.status === 400) {
      return { kind: 'empty', title: 'Nothing to analyze', body: detail ?? 'Type a few words first.', status: 400 };
    }
    if (f.status === 429) {
      const after = retryAfterSeconds(f);
      return {
        kind: 'rate',
        title: 'Easy on the decks',
        body: detail ?? `Too many requests in a row. Try again in ${after ? `${after} s` : 'a few seconds'}.`,
        status: 429,
      };
    }
    if (f.status >= 500) {
      return {
        kind: 'server',
        title: 'The DJ tripped over a cable',
        body: `Server error (${f.status}). Retry in a moment.`,
        status: f.status,
      };
    }
    return {
      kind: 'unknown',
      title: 'Something went wrong',
      body: `The server answered with an unexpected status (${f.status}). Retry in a moment.`,
      status: f.status,
    };
  }
  return {
    kind: 'unknown',
    title: 'Something went wrong',
    body: 'An unexpected error happened. Retry in a moment.',
  };
}

/** One-line copy for a failed share / mix load (shown in a toast or banner). */
export function mixErrorMessage(err: unknown, action: 'share' | 'load'): string {
  const f = httpFailure(err);
  if (f === 'network') return "Can't reach the server. Check your connection and try again.";
  if (f === 'timeout' || err instanceof ClientTimeoutError) return 'The server took too long. Try again in a moment.';
  if (f) {
    const detail = serverDetail(f.data);
    if (f.status === 429) return detail ?? 'Too many requests. Try again in a few minutes.';
    if (action === 'load' && (f.status === 404 || f.status === 400)) {
      return detail ?? 'This mix link is broken or no longer exists.';
    }
    if (f.status >= 500) return detail ?? `Server error (${f.status}). Try again in a moment.`;
    if (detail) return detail;
  }
  return action === 'share' ? "Couldn't create a share link. Try again." : "Couldn't load this mix.";
}

/** True when the failure means the server could not be reached at all. */
export function isUnreachable(e: UiError): boolean {
  return e.kind === 'network' || e.kind === 'timeout';
}
