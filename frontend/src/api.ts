import axios from "axios";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:8000";

/** Hard backstop for hung sockets; the UI applies its own 90 s timeout first. */
const NETWORK_TIMEOUT_MS = 95_000;

export const api = axios.create({
  baseURL: `${API_BASE}/api`,
  withCredentials: true,
  timeout: NETWORK_TIMEOUT_MS,
});

/* ------------------------------------------------------------------ types */

export type Track = {
  track_name: string;
  artist: string;
  youtube_url?: string | null;
  youtube_music_url?: string | null;
  embed_url?: string | null;
  thumbnail?: string | null;
  description?: string | null;
  published_at?: string | null;
  video_id?: string | null;
};

export type AnalyzeResponse = {
  session_id: string;
  emotion: string;
  /** 0–1. The live detector returns a value in a fixed band per mood. */
  confidence: number;
  track: Track | null;
  meme_url: string | null;
  quote: string | null;
};

export type HistoryItem = {
  id?: number;
  session_id?: string;
  text: string;
  emotion: string;
  /** ISO timestamp from the server (UTC, may lack a `Z`). */
  created_at: string;
};

export type HistoryResponse = {
  session_id: string;
  items: HistoryItem[];
};

/* ---------------------------------------------------------------- session */

let pendingSession: Promise<string> | null = null;

/**
 * Returns the device session id, creating one on first use.
 * The in-flight request is shared so two early callers (history on mount and a
 * fast first submit) never create two sessions.
 */
export async function ensureSession(): Promise<string> {
  const existing = localStorage.getItem("session_id");
  if (existing) return existing;
  if (!pendingSession) {
    pendingSession = api
      .get("/session")
      .then((res) => {
        const sid = res.data.session_id as string;
        localStorage.setItem("session_id", sid);
        return sid;
      })
      .finally(() => {
        pendingSession = null;
      });
  }
  return pendingSession;
}

/* -------------------------------------------------------------- endpoints */

export async function analyze(text: string): Promise<AnalyzeResponse> {
  const sid = await ensureSession();
  const res = await api.post<AnalyzeResponse>("/analyze", { text }, {
    headers: { "X-Session-Id": sid }
  });
  return res.data;
}

export async function history(): Promise<HistoryResponse> {
  const sid = await ensureSession();
  const res = await api.get<HistoryResponse>("/history", {
    headers: { "X-Session-Id": sid }
  });
  return res.data;
}

/**
 * Warm-up ping of the health route (GET /). The free-tier server sleeps when
 * idle; hitting it on page load starts the wake-up before the first analysis.
 */
export async function ping(): Promise<void> {
  await axios.get(`${API_BASE}/`, { timeout: NETWORK_TIMEOUT_MS });
}
