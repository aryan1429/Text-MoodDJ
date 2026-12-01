import { isAxiosError } from 'axios';
import { ResponseShapeError } from '../api';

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

/** Maps an axios / timeout / schema error to plain-language copy (DESIGN_SYSTEM §6.6). */
export function classifyError(err: unknown): UiError {
  if (err instanceof ClientTimeoutError) return TIMEOUT;
  if (err instanceof ResponseShapeError) {
    return {
      kind: 'server',
      title: 'The DJ sent something odd',
      body: 'The server answered in an unexpected format. Retry in a moment.',
    };
  }
  if (isAxiosError(err)) {
    if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') return TIMEOUT;
    const res = err.response;
    if (!res) {
      return {
        kind: 'network',
        title: "Can't reach the DJ",
        body: 'Check your connection, then retry.',
      };
    }
    const detail = (res.data as { detail?: unknown; retry_after_s?: unknown } | undefined)?.detail;
    if (res.status === 400) {
      return {
        kind: 'empty',
        title: 'Nothing to analyze',
        body: typeof detail === 'string' && detail ? detail : 'Type a few words first.',
        status: 400,
      };
    }
    if (res.status === 429) {
      const after = Number((res.data as { retry_after_s?: unknown } | undefined)?.retry_after_s ?? res.headers?.['retry-after']);
      return {
        kind: 'rate',
        title: 'Easy on the decks',
        body: `Too many requests in a row. Try again in ${Number.isFinite(after) && after > 0 ? `${after} s` : 'a few seconds'}.`,
        status: 429,
      };
    }
    if (res.status >= 500) {
      return {
        kind: 'server',
        title: 'The DJ tripped over a cable',
        body: `Server error (${res.status}). Retry in a moment.`,
        status: res.status,
      };
    }
    return {
      kind: 'unknown',
      title: 'Something went wrong',
      body: `The server answered with an unexpected status (${res.status}). Retry in a moment.`,
      status: res.status,
    };
  }
  return {
    kind: 'unknown',
    title: 'Something went wrong',
    body: 'An unexpected error happened. Retry in a moment.',
  };
}

/** True when the failure means the server could not be reached at all. */
export function isUnreachable(e: UiError): boolean {
  return e.kind === 'network' || e.kind === 'timeout';
}
