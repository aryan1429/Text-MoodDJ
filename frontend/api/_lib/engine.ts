import { HEURISTIC_VERSION, type EngineName } from '../../shared/constants.js';
import { analyzeHeuristic } from '../../shared/heuristics.js';
import type { MoodAnalysis } from '../../shared/schema.js';
import { LruCache, analysisCacheKey } from './cache.js';
import type { ServerConfig } from './env.js';
import { analyzeWithGroq } from './groq.js';

export type EngineResult = {
  analysis: MoodAnalysis;
  engine: EngineName;
  model?: string;
  cached: boolean;
  latency_ms: number;
};

type Cached = Pick<EngineResult, 'analysis' | 'engine' | 'model'>;

const cache = new LruCache<Cached>(500, 60 * 60 * 1000);

/** Test hook: a fresh cache per test. */
export function clearAnalysisCache() {
  cache.clear();
}

/**
 * Runs the best available engine. With GROQ_API_KEY the LLM answers (cache key
 * includes the model); on any LLM failure the deterministic heuristic answers
 * instead and is cached under the heuristic key, so a flaky LLM never pins a
 * fallback result under the LLM key.
 */
export async function runAnalysis(text: string, config: ServerConfig, now: () => number = () => performance.now()): Promise<EngineResult> {
  const started = now();
  const elapsed = () => Math.max(0, Math.round(now() - started));

  if (config.groqKey) {
    const llmKey = analysisCacheKey(text, `llm:${config.groqModel}`);
    const hit = cache.get(llmKey);
    if (hit) return { ...hit, cached: true, latency_ms: elapsed() };
    const heuristic = analyzeHeuristic(text).analysis;
    try {
      const { analysis, model } = await analyzeWithGroq(text, heuristic, {
        apiKey: config.groqKey,
        model: config.groqModel,
        fallbackModel: config.groqFallbackModel,
      });
      const value: Cached = { analysis, engine: 'groq-llm', model };
      cache.set(llmKey, value);
      return { ...value, cached: false, latency_ms: elapsed() };
    } catch {
      // Fall through to the heuristic engine (failure reason deliberately not exposed).
      return { analysis: heuristic, engine: 'heuristic', cached: false, latency_ms: elapsed() };
    }
  }

  const key = analysisCacheKey(text, `heuristic:${HEURISTIC_VERSION}`);
  const hit = cache.get(key);
  if (hit) return { ...hit, cached: true, latency_ms: elapsed() };
  const value: Cached = { analysis: analyzeHeuristic(text).analysis, engine: 'heuristic' };
  cache.set(key, value);
  return { ...value, cached: false, latency_ms: elapsed() };
}
