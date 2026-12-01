import { isAxiosError } from 'axios';
import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { EngineName, MoodKey } from '../../shared/constants';
import type { MixControls, MixState, MixStorage } from '../../shared/mix';
import type { StreamStage } from '../../shared/stream';
import { analyzeMoodStream, fetchTrack, getMix, health, type AnalyzeMoodResponse, type StreamEvent, type Track } from '../api';
import { ClientTimeoutError, classifyError, isUnreachable, mixErrorMessage, type UiError } from '../lib/errors';
import { addHistory, loadHistory, type HistoryItem } from '../lib/history';
import {
  addRecentMix,
  clearRecentMixes,
  isMixIdShape,
  loadRecentMixes,
  readInjectedMix,
  readInjectedMixError,
  recentFromMix,
  removeRecentMix,
  resultFromMix,
  type RecentMix,
} from '../lib/mixes';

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

/** Staged telemetry of one analysis request (server-sent events), timestamps relative to the request start. */
export type Pipeline = {
  startedAt: number;
  /** ms after startedAt at which each stage arrived. */
  stages: Partial<Record<StreamStage, number>>;
  engine: EngineName | null;
  model: string | null;
  /** True when the server streamed stages (false: JSON fallback). */
  streamed: boolean;
};

/** A /mix/:id link being shown (origin "shared"). */
export type SharedState =
  | { status: 'loading'; id: string }
  | { status: 'ready'; id: string; views: number | null; storage: MixStorage; createdAt: string; hasText: boolean }
  | { status: 'error'; id: string; message: string };

export type MoodDjState = {
  phase: Phase;
  /** Text of the request in flight or last attempted (used by Retry). */
  lastText: string | null;
  /** Latest successful result; kept on screen while re-analyzing or on error. */
  result: AnalyzeMoodResponse | null;
  /** The text that produced `result` (null for a shared mix without text). */
  resultText: string | null;
  /** Increments on every new result (keys enter animation, resets the players). */
  resultSeq: number;
  /** Synth controls to load with the current result (a shared mix), else null (analysis defaults). */
  controls: MixControls | null;
  /** Where the current result came from. */
  origin: 'live' | 'shared';
  shared: SharedState | null;
  pipeline: Pipeline | null;
  error: UiError | null;
  startedAt: number | null;
  server: ServerState;
  engines: EngineInfo;
  track: TrackState;
  history: HistoryState;
  mixes: RecentMix[];
};

type Action =
  | { type: 'start'; text: string; at: number }
  | { type: 'waking' }
  | { type: 'stage'; stage: StreamStage; at: number; engine?: EngineName; model?: string }
  | { type: 'success'; text: string; data: AnalyzeMoodResponse; streamed: boolean }
  | { type: 'resolve'; data: AnalyzeMoodResponse }
  | { type: 'failure'; error: UiError }
  | { type: 'dismiss' }
  | { type: 'server'; server: ServerState; engines?: EngineInfo }
  | { type: 'track'; track: Partial<TrackState> }
  | { type: 'history'; items: HistoryItem[] }
  | { type: 'mixes'; items: RecentMix[] }
  | { type: 'shared-loading'; id: string }
  | { type: 'shared-error'; id: string; message: string }
  | { type: 'hydrate'; id: string; mix: MixState; views: number | null; storage: MixStorage }
  | { type: 'leave-shared' };

const EMPTY_TRACK: TrackState = { phase: 'idle', track: null, memeUrl: null, startedAt: null };

function trackFromResult(data: AnalyzeMoodResponse): TrackState {
  if (data.track_status === 'ready' && data.track) {
    return { phase: 'ready', track: data.track, memeUrl: data.meme_url, startedAt: null };
  }
  if (data.track_status === 'unavailable') return { phase: 'none', track: null, memeUrl: data.meme_url, startedAt: null };
  return { phase: 'loading', track: null, memeUrl: null, startedAt: Date.now() };
}

export function reducer(state: MoodDjState, action: Action): MoodDjState {
  switch (action.type) {
    case 'start':
      return {
        ...state,
        phase: 'analyzing',
        lastText: action.text,
        error: null,
        startedAt: action.at,
        pipeline: { startedAt: action.at, stages: {}, engine: null, model: null, streamed: false },
      };
    case 'waking':
      return state.phase === 'analyzing' ? { ...state, phase: 'waking' } : state;
    case 'stage': {
      const p = state.pipeline;
      if (!p) return state;
      return {
        ...state,
        pipeline: {
          ...p,
          streamed: true,
          stages: { ...p.stages, [action.stage]: Math.max(0, action.at - p.startedAt) },
          engine: action.engine ?? p.engine,
          model: action.model ?? p.model,
        },
      };
    }
    case 'success':
      return {
        ...state,
        phase: 'success',
        result: action.data,
        resultText: action.text,
        resultSeq: state.resultSeq + 1,
        controls: null,
        origin: 'live',
        shared: null,
        pipeline: state.pipeline
          ? { ...state.pipeline, streamed: action.streamed, engine: action.data.engine, model: action.data.model ?? null }
          : null,
        error: null,
        startedAt: null,
        server: 'online',
        track: trackFromResult(action.data),
      };
    case 'resolve': {
      // The stream's final answer for the result already on screen (adds the track).
      if (!state.result || state.origin !== 'live') return state;
      const next = trackFromResult(action.data);
      return {
        ...state,
        result: action.data,
        track: next.phase === 'loading' ? state.track : next,
      };
    }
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
    case 'mixes':
      return { ...state, mixes: action.items };
    case 'shared-loading':
      return { ...state, shared: { status: 'loading', id: action.id } };
    case 'shared-error':
      return state.shared?.id === action.id ? { ...state, shared: { status: 'error', id: action.id, message: action.message } } : state;
    case 'hydrate': {
      const result = resultFromMix(action.mix);
      return {
        ...state,
        phase: 'success',
        result,
        resultText: action.mix.text,
        resultSeq: state.resultSeq + 1,
        controls: action.mix.controls,
        origin: 'shared',
        shared: {
          status: 'ready',
          id: action.id,
          views: action.views,
          storage: action.storage,
          createdAt: action.mix.created_at,
          hasText: !!action.mix.text,
        },
        pipeline: null,
        error: null,
        startedAt: null,
        track: trackFromResult(result),
      };
    }
    case 'leave-shared':
      return { ...state, origin: 'live', shared: null };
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
    controls: null,
    origin: 'live',
    shared: null,
    pipeline: null,
    error: null,
    startedAt: null,
    server: 'connecting',
    engines: null,
    track: EMPTY_TRACK,
    history: { status: 'ready', items: loadHistory() },
    mixes: loadRecentMixes(),
  };
}

function withTimeout<T>(p: Promise<T>, ms: number, onTimeout?: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = window.setTimeout(() => {
      onTimeout?.();
      reject(new ClientTimeoutError());
    }, ms);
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
  const mixesRef = useRef(state.mixes);
  const trackAbort = useRef<AbortController | null>(null);
  const analyzeAbort = useRef<AbortController | null>(null);
  const mixAbort = useRef<AbortController | null>(null);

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
      analyzeAbort.current?.abort();
      mixAbort.current?.abort();
      const ctrl = new AbortController();
      analyzeAbort.current = ctrl;
      dispatch({ type: 'start', text, at: Date.now() });
      const wakeTimer = window.setTimeout(() => {
        if (reqId.current === id) dispatch({ type: 'waking' });
      }, WAKING_AFTER_MS);

      // The mood already on screen (set at `validated`); an object so TypeScript does not narrow it to null.
      const shown: { mood: MoodKey | null } = { mood: null };
      const show = (data: AnalyzeMoodResponse, streamed: boolean) => {
        shown.mood = data.mood;
        trackAbort.current?.abort();
        dispatch({ type: 'success', text, data, streamed });
        historyRef.current = addHistory(historyRef.current, text, data.mood);
        dispatch({ type: 'history', items: historyRef.current });
        // The result is on screen: a new analysis may start while the track is still coming.
        busyRef.current = false;
        window.clearTimeout(wakeTimer);
      };
      const onEvent = (e: StreamEvent) => {
        if (reqId.current !== id) return;
        const at = Date.now();
        if (e.event === 'cache-hit') dispatch({ type: 'stage', stage: e.event, at, engine: e.data.engine });
        else if (e.event === 'analyzing') dispatch({ type: 'stage', stage: e.event, at, engine: e.data.engine, model: e.data.model });
        else if (e.event !== 'error') dispatch({ type: 'stage', stage: e.event, at });
        if (e.event === 'validated') show(e.data, true);
      };

      try {
        const data = await withTimeout(analyzeMoodStream(text, onEvent, ctrl.signal), CLIENT_TIMEOUT_MS, () => ctrl.abort());
        if (reqId.current !== id) return false;
        if (shown.mood) dispatch({ type: 'resolve', data });
        else show(data, false);
        if (data.track_status === 'pending') void loadTrack(data.mood);
        return true;
      } catch (err) {
        if (reqId.current !== id) return false;
        if (shown.mood) {
          // The stream broke after the result was shown: fetch the track the classic way.
          void loadTrack(shown.mood);
          return true;
        }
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

  /** Remembers a mix in the Recent mixes list (this device). */
  const rememberMix = useCallback((id: string, mix: MixState, kind: RecentMix['kind']) => {
    mixesRef.current = addRecentMix(mixesRef.current, recentFromMix(id, mix, kind));
    dispatch({ type: 'mixes', items: mixesRef.current });
  }, []);

  const forgetMix = useCallback((id: string) => {
    mixesRef.current = removeRecentMix(mixesRef.current, id);
    dispatch({ type: 'mixes', items: mixesRef.current });
  }, []);

  const forgetAllMixes = useCallback(() => {
    mixesRef.current = clearRecentMixes();
    dispatch({ type: 'mixes', items: mixesRef.current });
  }, []);

  /**
   * Shows a shared mix: from the JSON the /mix/:id page embedded when present,
   * otherwise from GET /api/mixes/:id. Cancels any analysis in flight.
   */
  const openMix = useCallback(
    async (id: string) => {
      // Cancel an analysis in flight (its late answer must not replace the mix).
      if (busyRef.current) reqId.current++;
      busyRef.current = false;
      analyzeAbort.current?.abort();
      trackAbort.current?.abort();
      mixAbort.current?.abort();
      const ctrl = new AbortController();
      mixAbort.current = ctrl;
      dispatch({ type: 'shared-loading', id });
      if (!isMixIdShape(id)) {
        dispatch({ type: 'shared-error', id, message: 'This mix link is incomplete or damaged. Check that you copied all of it.' });
        return;
      }
      const injectedError = readInjectedMixError(id);
      if (injectedError) {
        dispatch({ type: 'shared-error', id, message: injectedError });
        return;
      }
      const injected = readInjectedMix(id);
      try {
        const data = injected ?? (await withTimeout(getMix(id, ctrl.signal), CLIENT_TIMEOUT_MS, () => ctrl.abort()));
        if (ctrl.signal.aborted) return;
        dispatch({ type: 'hydrate', id, mix: data.mix, views: data.views, storage: data.storage });
        rememberMix(id, data.mix, 'opened');
      } catch (err) {
        if (ctrl.signal.aborted && !(err instanceof ClientTimeoutError)) return;
        dispatch({ type: 'shared-error', id, message: mixErrorMessage(err, 'load') });
      }
    },
    [rememberMix],
  );

  const leaveShared = useCallback(() => {
    mixAbort.current?.abort();
    dispatch({ type: 'leave-shared' });
  }, []);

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
      analyzeAbort.current?.abort();
      mixAbort.current?.abort();
    };
  }, []);

  return {
    state,
    busy,
    analyze,
    retry,
    dismissError,
    spinTrack,
    openMix,
    leaveShared,
    rememberMix,
    forgetMix,
    forgetAllMixes,
  };
}
