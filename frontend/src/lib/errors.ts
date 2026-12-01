import { isAxiosError } from 'axios';

export type UiErrorKind = 'network' | 'timeout' | 'empty' | 'server' | 'unknown';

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

/** Maps an axios / timeout error to plain-language copy (DESIGN_SYSTEM §6.6). */
export function classifyError(err: unknown): UiError {
  if (err instanceof ClientTimeoutError) {
    return {
      kind: 'timeout',
      title: 'The DJ is taking too long',
      body: "The server didn't answer in 90 seconds. Retry usually works once it's awake.",
    };
  }
  if (isAxiosError(err)) {
    if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') {
      return {
        kind: 'timeout',
        title: 'The DJ is taking too long',
        body: "The server didn't answer in time. Retry usually works once it's awake.",
      };
    }
    const res = err.response;
    if (!res) {
      return {
        kind: 'network',
        title: "Can't reach the DJ",
        body: 'Check your connection, then retry. The server may still be starting.',
      };
    }
    if (res.status === 400) {
      const detail = (res.data as { detail?: unknown } | undefined)?.detail;
      return {
        kind: 'empty',
        title: 'Nothing to analyze',
        body: typeof detail === 'string' && detail !== 'text is required' ? detail : 'Type a few words first.',
        status: 400,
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
