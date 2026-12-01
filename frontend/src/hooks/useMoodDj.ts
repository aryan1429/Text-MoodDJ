import { useCallback, useEffect, useReducer, useRef } from 'react';
import { analyze as apiAnalyze, history as apiHistory, ping, type AnalyzeResponse, type HistoryItem } from '../api';
import { ClientTimeoutError, classifyError, isUnreachable, type UiError } from '../lib/errors';

export const WAKING_AFTER_MS = 4_000;
export const CLIENT_TIMEOUT_MS = 90_000;
/** Render's free tier sleeps after ~15 min idle; re-check the pill after a long hidden spell. */
export const REPING_AFTER_HIDDEN_MS = 10 * 60_000;

export type Phase = 'idle' | 'analyzing' | 'waking' | 'success' | 'error';
export type ServerState = 'connecting' | 'waking' | 'online' | 'offline';
export type HistoryState = { status: 'loading' | 'ready' | 'error'; items: HistoryItem[] };

export type MoodDjState = {
  phase: Phase;
  /** Text of the request in flight or last attempted (used by Retry). */
  lastText: string | null;
  /** Latest successful result; kept on screen while re-analyzing or on error. */
  result: AnalyzeResponse | null;
  /** The text that produced `result`. */
  resultText: string | null;
  /** Increments on every new result (keys enter animation, resets the player). */
  resultSeq: number;
  error: UiError | null;
  startedAt: number | null;
  server: ServerState;
  history: HistoryState;
};

type Action =
  | { type: 'start'; text: string; at: number }
  | { type: 'waking' }
  | { type: 'success'; text: string; data: AnalyzeResponse }
  | { type: 'failure'; error: UiError }
  | { type: 'dismiss' }
  | { type: 'server'; server: ServerState }
  | { type: 'history-loading' }
  | { type: 'history-ready'; items: HistoryItem[] }
  | { type: 'history-error' };

const initialState: MoodDjState = {
  phase: 'idle',
  lastText: null,
  result: null,
  resultText: null,
  resultSeq: 0,
  error: null,
  startedAt: null,
  server: 'connecting',
  history: { status: 'loading', items: [] },
};

function reducer(state: MoodDjState, action: Action): MoodDjState {
  switch (action.type) {
    case 'start':
      return { ...state, phase: 'analyzing', lastText: action.text, error: null, startedAt: action.at };
    case 'waking':
      if (state.phase !== 'analyzing') return state;
      // Unconditional: a tab opened before the free server fell asleep still says
      // "Online", which would contradict the "Waking up the DJ" status. Success resets it.
      return { ...state, phase: 'waking', server: 'waking' };
    case 'success':
      return {
        ...state,
        phase: 'success',
        result: action.data,
        resultText: action.text,
        resultSeq: state.resultSeq + 1,
        error: null,
        startedAt: null,
        server: 'online',
      };
    case 'failure':
      return {
        ...state,
        phase: 'error',
        error: action.error,
        startedAt: null,
        server: isUnreachable(action.error) ? 'offline' : state.server === 'connecting' ? 'online' : state.server,
      };
    case 'dismiss':
      if (state.phase !== 'error') return state;
      return { ...state, phase: state.result ? 'success' : 'idle', error: null };
    case 'server':
      return { ...state, server: action.server };
    case 'history-loading':
      return { ...state, history: { ...state.history, status: state.history.items.length ? 'ready' : 'loading' } };
    case 'history-ready':
      return { ...state, history: { status: 'ready', items: action.items } };
    case 'history-error':
      return { ...state, history: { ...state.history, status: state.history.items.length ? 'ready' : 'error' } };
    default:
      return state;
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = window.setTimeout(() => reject(new ClientTimeoutError()), ms);
    p.then(
      (v) => {
        window.clearTimeout(t);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(t);
        reject(e);
      },
    );
  });
}

export function useMoodDj() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const reqId = useRef(0);
  const busy = state.phase === 'analyzing' || state.phase === 'waking';
  /** Synchronous guard so a double click / chip + shortcut cannot start two requests. */
  const busyRef = useRef(false);

  const refreshHistory = useCallback(async () => {
    dispatch({ type: 'history-loading' });
    try {
      const h = await withTimeout(apiHistory(), CLIENT_TIMEOUT_MS);
      dispatch({ type: 'history-ready', items: Array.isArray(h?.items) ? h.items : [] });
    } catch {
      dispatch({ type: 'history-error' });
    }
  }, []);

  const analyze = useCallback(
    async (rawText: string): Promise<boolean> => {
      const text = rawText.trim();
      if (!text || busyRef.current) return false;
      busyRef.current = true;
      const id = ++reqId.current;
      dispatch({ type: 'start', text, at: Date.now() });
      const wakeTimer = window.setTimeout(() => {
        if (reqId.current === id) dispatch({ type: 'waking' });
      }, WAKING_AFTER_MS);
      try {
        const data = await withTimeout(apiAnalyze(text), CLIENT_TIMEOUT_MS);
        if (reqId.current !== id) return false;
        dispatch({ type: 'success', text, data });
        void refreshHistory();
        return true;
      } catch (err) {
        if (reqId.current !== id) return false;
        dispatch({ type: 'failure', error: classifyError(err) });
        return false;
      } finally {
        window.clearTimeout(wakeTimer);
        if (reqId.current === id) busyRef.current = false;
      }
    },
    [refreshHistory],
  );

  const retry = useCallback(() => {
    if (state.lastText) void analyze(state.lastText);
  }, [analyze, state.lastText]);

  const dismissError = useCallback(() => dispatch({ type: 'dismiss' }), []);

  // Warm-up ping drives the server pill: on mount (history loads alongside) and
  // again when the tab comes back after a long hidden spell, so the pill is
  // accurate before the user types. Analyze results always win over a ping.
  useEffect(() => {
    let cancelled = false;
    let wakeTimer = 0;
    let pingSeq = 0;
    let hiddenAt: number | null = null;

    const warmUp = () => {
      const seq = ++pingSeq;
      const startReq = reqId.current;
      const current = () => !cancelled && seq === pingSeq && reqId.current === startReq;
      window.clearTimeout(wakeTimer);
      wakeTimer = window.setTimeout(() => {
        if (current()) dispatch({ type: 'server', server: 'waking' });
      }, WAKING_AFTER_MS);
      withTimeout(ping(), CLIENT_TIMEOUT_MS)
        .then(() => {
          if (current()) dispatch({ type: 'server', server: 'online' });
        })
        .catch(() => {
          if (current()) dispatch({ type: 'server', server: 'offline' });
        })
        .finally(() => {
          if (seq === pingSeq) window.clearTimeout(wakeTimer);
        });
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      const away = hiddenAt == null ? 0 : Date.now() - hiddenAt;
      hiddenAt = null;
      if (away >= REPING_AFTER_HIDDEN_MS && !busyRef.current) warmUp();
    };

    warmUp();
    void refreshHistory();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearTimeout(wakeTimer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshHistory]);

  return { state, busy, analyze, retry, dismissError, refreshHistory };
}
