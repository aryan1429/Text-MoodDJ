import { isAxiosError } from 'axios';
import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { MoodKey } from '../../shared/constants';
import { analyzeMood, fetchTrack, health, type AnalyzeMoodResponse, type Track } from '../api';
import { ClientTimeoutError, classifyError, isUnreachable, type UiError } from '../lib/errors';
import { addHistory, loadHistory, type HistoryItem } from '../lib/history';

export const WAKING_AFTER_MS = 4_000;
/** The mood API answers in well under a second (heuristic) or a few seconds (LLM). */
export const CLIENT_TIMEOUT_MS = 35_000;
/** The legacy track server (Render free tier) can take up to a minute to wake. */
export const TRACK_BUDGET_MS = 75_000;
const TRACK_RETRY_MS = 2_500;
export const REPING_AFTER_HIDDEN_MS = 10 * 60_000;

export type Phase = 'idle' | 'analyzing' | 'waking' | 'success' | 'error';
export type ServerState = 'connecting' | 'waking' | 'online' | 'offline';
export type HistoryState = { status: 'loading' | 'ready' | 'error'; items: HistoryItem[] };
export type TrackPhase = 'idle' | 'loading' | 'waking' | 'ready' | 'none' | 'error';
export type TrackState = {
  phase: TrackPhase;
  track: Track | null;
  memeUrl: string | null;
  startedAt: number | null;
};
export type EngineInfo = { llm: boolean } | null;

export type MoodDjState = {
  phase: Phase;
  /** Text of the request in flight or last attempted (used by Retry). */
  lastText: string | null;
  /** Latest successful result; kept on screen while re-analyzing or on error. */
  result: AnalyzeMoodResponse | null;
  /** The text that produced `result`. */
  resultText: string | null;
  /** Increments on every new result (keys enter animation, resets the players). */
  resultSeq: number;
  error: UiError | null;
  startedAt: number | null;
  server: ServerState;
  engines: EngineInfo;
  track: TrackState;
  history: HistoryState;
};

type Action =
  | { type: 'start'; text: string; at: number }
  | { type: 'waking' }
  | { type: 'success'; text: string; data: AnalyzeMoodResponse }
  | { type: 'failure'; error: UiError }
  | { type: 'dismiss' }
  | { type: 'server'; server: ServerState; engines?: EngineInfo }
  | { type: 'track'; track: Partial<TrackState> }
  | { type: 'history'; items: HistoryItem[] };

const EMPTY_TRACK: TrackState = { phase: 'idle', track: null, memeUrl: null, startedAt: null };

function trackFromResult(data: AnalyzeMoodResponse): TrackState {
  if (data.track_status === 'ready' && data.track) {
    return { phase: 'ready', track: data.track, memeUrl: data.meme_url, startedAt: null };
  }
  if (data.track_status === 'unavailable') return { phase: 'none', track: null, memeUrl: data.meme_url, startedAt: null };
  return { phase: 'loading', track: null, memeUrl: null, startedAt: Date.now() };
}

function reducer(state: MoodDjState, action: Action): MoodDjState {
  switch (action.type) {
    case 'start':
      return { ...state, phase: 'analyzing', lastText: action.text, error: null, startedAt: action.at };
    case 'waking':
      return state.phase === 'analyzing' ? { ...state, phase: 'waking' } : state;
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
        track: trackFromResult(action.data),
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
      return { ...state, server: action.server, engines: action.engines !== undefined ? action.engines : state.engines };
    case 'track':
      return { ...state, track: { ...state.track, ...action.track } };
    case 'history':
      return { ...state, history: { status: 'ready', items: action.items } };
    default:
      return state;
  }
}

function initState(): MoodDjState {
  return {
    phase: 'idle',
    lastText: null,
    result: null,
    resultText: null,
    resultSeq: 0,
    error: null,
    startedAt: null,
    server: 'connecting',
    engines: null,
    track: EMPTY_TRACK,
    history: { status: 'ready', items: loadHistory() },
  };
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

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = window.setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      window.clearTimeout(t);
      resolve();
    });
  });

export function useMoodDj() {
  const [state, dispatch] = useReducer(reducer, undefined, initState);
  const reqId = useRef(0);
  const busy = state.phase === 'analyzing' || state.phase === 'waking';
  /** Synchronous guard so a double click / chip + shortcut cannot start two requests. */
  const busyRef = useRef(false);
  const historyRef = useRef(state.history.items);
  const trackAbort = useRef<AbortController | null>(null);

  /**
   * Fetches a track for `mood` from GET /api/track, polling while the legacy
   * server wakes up (503) for up to 75 s. A newer call cancels an older one.
   */
  const loadTrack = useCallback(async (mood: MoodKey) => {
    trackAbort.current?.abort();
    const ctrl = new AbortController();
    trackAbort.current = ctrl;
    const started = Date.now();
    dispatch({ type: 'track', track: { phase: 'loading', startedAt: started } });
    const wakeTimer = window.setTimeout(() => {
      if (!ctrl.signal.aborted) dispatch({ type: 'track', track: { phase: 'waking' } });
    }, WAKING_AFTER_MS);
    try {
      while (!ctrl.signal.aborted) {
        try {
          const res = await fetchTrack(mood, ctrl.signal);
          if (ctrl.signal.aborted) return;
          dispatch({
            type: 'track',
            track: { phase: res.track ? 'ready' : 'none', track: res.track, memeUrl: res.meme_url, startedAt: null },
          });
          return;
        } catch (err) {
          if (ctrl.signal.aborted) return;
          const status = isAxiosError(err) ? err.response?.status : undefined;
          const retryable = status === undefined || status === 429 || status >= 500;
          if (!retryable || Date.now() - started > TRACK_BUDGET_MS) {
            dispatch({ type: 'track', track: { phase: 'error', startedAt: null } });
            return;
          }
          await sleep(status === 429 ? 5_000 : TRACK_RETRY_MS, ctrl.signal);
        }
      }
    } finally {
      window.clearTimeout(wakeTimer);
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
        const data = await withTimeout(analyzeMood(text), CLIENT_TIMEOUT_MS);
        if (reqId.current !== id) return false;
        trackAbort.current?.abort();
        dispatch({ type: 'success', text, data });
        historyRef.current = addHistory(historyRef.current, text, data.mood);
        dispatch({ type: 'history', items: historyRef.current });
        if (data.track_status === 'pending') void loadTrack(data.mood);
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
    [loadTrack],
  );

  const retry = useCallback(() => {
    if (state.lastText) void analyze(state.lastText);
  }, [analyze, state.lastText]);

  /** "Spin another": a new random pick for the current mood, without re-analyzing. */
  const spinTrack = useCallback(() => {
    if (state.result) void loadTrack(state.result.mood);
  }, [loadTrack, state.result]);

  const dismissError = useCallback(() => dispatch({ type: 'dismiss' }), []);

  // Health ping drives the server pill: on mount and again when the tab comes
  // back after a long hidden spell. Analyze results always win over a ping.
  useEffect(() => {
    let cancelled = false;
    let pingSeq = 0;
    let hiddenAt: number | null = null;

    const ping = () => {
      const seq = ++pingSeq;
      const startReq = reqId.current;
      const current = () => !cancelled && seq === pingSeq && reqId.current === startReq;
      withTimeout(health(), CLIENT_TIMEOUT_MS)
        .then((h) => {
          if (current()) dispatch({ type: 'server', server: 'online', engines: { llm: h.engines.llm } });
        })
        .catch(() => {
          if (current()) dispatch({ type: 'server', server: 'offline' });
        });
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      const away = hiddenAt == null ? 0 : Date.now() - hiddenAt;
      hiddenAt = null;
      if (away >= REPING_AFTER_HIDDEN_MS && !busyRef.current) ping();
    };

    ping();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      trackAbort.current?.abort();
    };
  }, []);

  return { state, busy, analyze, retry, dismissError, spinTrack };
}
