import { HEURISTIC_VERSION, type EngineName } from '../../shared/constants.js';
import { analyzeHeuristic } from '../../shared/heuristics.js';
import type { MoodAnalysis } from '../../shared/schema.js';
import { analysisCacheKey } from './cache.js';
import type { ServerConfig } from './env.js';
import { analyzeWithGroq } from './groq.js';
import type { CachedAnalysis, Store } from './store/index.js';

export type EngineResult = {
  analysis: MoodAnalysis;
  engine: EngineName;
  model?: string;
  cached: boolean;
  latency_ms: number;
};

type AnalysisCache = Pick<Store, 'getCachedAnalysis' | 'setCachedAnalysis'>;

/** Which engine will answer and the cache key it answers under. */
export function plannedEngine(text: string, config: Pick<ServerConfig, 'groqKey' | 'groqModel'>) {
  if (config.groqKey) {
    return { engine: 'groq-llm' as const, model: config.groqModel, key: analysisCacheKey(text, `llm:${config.groqModel}`) };
  }
  return { engine: 'heuristic' as const, model: undefined, key: analysisCacheKey(text, `heuristic:${HEURISTIC_VERSION}`) };
}

/** Cache lookup only (the streaming route uses it to set X-Cache before the body starts). */
export async function lookupAnalysis(text: string, config: ServerConfig, cache: AnalysisCache): Promise<CachedAnalysis | undefined> {
  try {
    return await cache.getCachedAnalysis(plannedEngine(text, config).key);
  } catch {
    return undefined;
  }
}

/**
 * Runs the best available engine (no cache read). With GROQ_API_KEY the LLM
 * answers and is cached under its model's key; on any LLM failure the
 * deterministic heuristic answers instead and is *not* cached under the LLM
 * key, so a flaky LLM never pins a fallback result.
 */
export async function computeAnalysis(text: string, config: ServerConfig, cache: AnalysisCache): Promise<CachedAnalysis> {
  const plan = plannedEngine(text, config);
  const save = async (value: CachedAnalysis) => {
    try {
      await cache.setCachedAnalysis(plan.key, value);
    } catch {
      // A cache write failure never fails the analysis.
    }
    return value;
  };

  if (config.groqKey) {
    const heuristic = analyzeHeuristic(text).analysis;
    try {
      const { analysis, model } = await analyzeWithGroq(text, heuristic, {
        apiKey: config.groqKey,
        model: config.groqModel,
        fallbackModel: config.groqFallbackModel,
      });
      return save({ analysis, engine: 'groq-llm', model });
    } catch {
      // Failure reason deliberately not exposed.
      return { analysis: heuristic, engine: 'heuristic' };
    }
  }
  return save({ analysis: analyzeHeuristic(text).analysis, engine: 'heuristic' });
}

/** Cache read, then compute on a miss. */
export async function runAnalysis(
  text: string,
  config: ServerConfig,
  cache: AnalysisCache,
  now: () => number = () => performance.now(),
): Promise<EngineResult> {
  const started = now();
  const elapsed = () => Math.max(0, Math.round(now() - started));
  const hit = await lookupAnalysis(text, config, cache);
  if (hit) return { ...hit, cached: true, latency_ms: elapsed() };
  const fresh = await computeAnalysis(text, config, cache);
  return { ...fresh, cached: false, latency_ms: elapsed() };
}
