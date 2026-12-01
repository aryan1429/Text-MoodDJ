/**
 * Picks the storage adapter from the environment, once per instance:
 * MongoStore when MONGODB_URI is set, otherwise StatelessStore. Adding the
 * env var on Vercel (and redeploying) upgrades the app with no code change.
 */
import type { ServerConfig } from '../env.js';
import { MongoStore } from './mongo.js';
import { StatelessStore, memoryCache, memoryLimiter } from './stateless.js';
import type { Store } from './types.js';

export type { Store, GetMixResult, CachedAnalysis } from './types.js';

let current: { key: string; store: Store } | null = null;
let override: Store | null = null;

export function getStore(config: Pick<ServerConfig, 'mongoUri' | 'mongoDb'>): Store {
  if (override) return override;
  const key = config.mongoUri ? `mongo:${config.mongoDb}:${config.mongoUri}` : 'stateless';
  if (current?.key !== key) {
    current = { key, store: config.mongoUri ? MongoStore.fromUri(config.mongoUri, config.mongoDb) : new StatelessStore() };
  }
  return current.store;
}

/** Test hook: optionally force an adapter, and empty the per-instance memory cache and limiter. */
export function resetStoreForTests(store: Store | null = null) {
  override = store;
  current = null;
  memoryCache.clear();
  memoryLimiter.clear();
}
