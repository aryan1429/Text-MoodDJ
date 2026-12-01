/**
 * MongoStore: used when MONGODB_URI is set.
 *
 * Collections (database MONGODB_DB, default "textmooddj"):
 *   mixes       { _id: nanoid(8), state: MixState, createdAt: Date, views: number }
 *               index { createdAt: -1 }
 *   cache       { _id: sha256 hex, value: CachedAnalysis, expiresAt: Date }
 *               TTL index { expiresAt: 1 } expireAfterSeconds 0 (7-day entries)
 *   ratelimits  { _id: "<policy>:<hashed ip>:<window index>", count: number, expiresAt: Date }
 *               TTL index { expiresAt: 1 } expireAfterSeconds 0
 *
 * One MongoClient per warm instance (cached on globalThis), a small pool and
 * short timeouts. A circuit breaker skips the database for 30 s after a
 * failure; meanwhile every call degrades to the stateless behaviour (stateless
 * mix ids, in-memory cache and limiter), so the app keeps working.
 */
import { MongoClient, type Collection, type Db } from 'mongodb';
import { MixStateSchema, mixIdKind, type MixState, type MixStorage } from '../../../shared/mix.js';
import { encodeMixId } from '../codec.js';
import { newMixId } from '../ids.js';
import { fixedWindow, fixedWindowResult, type RateLimitPolicy, type RateLimitResult } from '../rateLimit.js';
import { decodeStatelessMix, memoryCache, memoryLimiter } from './stateless.js';
import {
  ANALYSIS_CACHE_TTL_MS,
  CachedAnalysisSchema,
  type CachedAnalysis,
  type GetMixResult,
  type Store,
} from './types.js';

export type MixDoc = { _id: string; state: MixState; createdAt: Date; views: number };
export type CacheDoc = { _id: string; value: CachedAnalysis; expiresAt: Date };
export type RateDoc = { _id: string; count: number; expiresAt: Date };

export const DEFAULT_DB_NAME = 'textmooddj';
const BREAKER_MS = 30_000;

const isDuplicateKey = (err: unknown) => !!err && typeof err === 'object' && (err as { code?: unknown }).code === 11000;

type GlobalMongo = { uri: string; promise: Promise<MongoClient> };
const g = globalThis as typeof globalThis & { __tmdMongo?: GlobalMongo };

/** Connects once per instance and reuses the client across invocations. */
export function getMongoClient(uri: string): Promise<MongoClient> {
  if (g.__tmdMongo && g.__tmdMongo.uri === uri) return g.__tmdMongo.promise;
  const client = new MongoClient(uri, {
    appName: 'text-mood-dj',
    maxPoolSize: 5,
    minPoolSize: 0,
    // Close idle sockets quickly: serverless instances freeze between requests.
    maxIdleTimeMS: 15_000,
    serverSelectionTimeoutMS: 3_000,
    connectTimeoutMS: 3_000,
    socketTimeoutMS: 8_000,
  });
  const promise = client.connect().catch((err: unknown) => {
    if (g.__tmdMongo?.promise === promise) g.__tmdMongo = undefined; // retry on the next call
    throw err;
  });
  g.__tmdMongo = { uri, promise };
  return promise;
}

export class MongoStore implements Store {
  readonly kind = 'mongo' as const;
  private downUntil = 0;
  private indexes: Promise<void> | null = null;

  constructor(
    private readonly getDb: () => Promise<Db>,
    private readonly now: () => number = Date.now,
  ) {}

  static fromUri(uri: string, dbName = DEFAULT_DB_NAME): MongoStore {
    return new MongoStore(async () => (await getMongoClient(uri)).db(dbName));
  }

  /** Runs `fn` against the database unless the breaker is open; on failure opens it and returns `fallback()`. */
  private async withDb<T>(fn: (db: Db) => Promise<T>, fallback: () => T | Promise<T>): Promise<T> {
    if (this.now() < this.downUntil) return fallback();
    try {
      const db = await this.getDb();
      await this.ensureIndexes(db);
      return await fn(db);
    } catch (err) {
      // A write conflict is not an outage: answer from the fallback without opening the breaker.
      if (!isDuplicateKey(err)) this.downUntil = this.now() + BREAKER_MS;
      return fallback();
    }
  }

  private ensureIndexes(db: Db): Promise<void> {
    if (!this.indexes) {
      this.indexes = Promise.all([
        db.collection<MixDoc>('mixes').createIndex({ createdAt: -1 }),
        db.collection<CacheDoc>('cache').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        db.collection<RateDoc>('ratelimits').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      ]).then(
        () => undefined,
        (err: unknown) => {
          this.indexes = null; // try again next time
          throw err;
        },
      );
    }
    return this.indexes;
  }

  async createMix(state: MixState): Promise<{ id: string; storage: MixStorage }> {
    const stateless = () => ({ id: encodeMixId(state), storage: 'stateless' as const });
    return this.withDb<{ id: string; storage: MixStorage }>(async (db) => {
      const mixes: Collection<MixDoc> = db.collection<MixDoc>('mixes');
      for (let attempt = 0; attempt < 4; attempt++) {
        const id = newMixId();
        try {
          await mixes.insertOne({ _id: id, state, createdAt: new Date(state.created_at), views: 0 });
          return { id, storage: 'mongo' as const };
        } catch (err) {
          if (!isDuplicateKey(err)) throw err;
        }
      }
      throw new Error('Could not allocate a unique mix id');
    }, stateless);
  }

  async getMix(id: string, opts: { countView?: boolean } = {}): Promise<GetMixResult> {
    const kind = mixIdKind(id);
    if (kind === 'stateless') return decodeStatelessMix(id);
    if (kind !== 'stored') return { status: 'invalid', detail: 'That is not a valid mix id.' };
    return this.withDb<GetMixResult>(
      async (db) => {
        const mixes = db.collection<MixDoc>('mixes');
        const doc = opts.countView
          ? await mixes.findOneAndUpdate({ _id: id }, { $inc: { views: 1 } }, { returnDocument: 'after' })
          : await mixes.findOne({ _id: id });
        if (!doc) return { status: 'not-found', detail: 'This mix does not exist (or was removed).' };
        const parsed = MixStateSchema.safeParse(doc.state);
        if (!parsed.success) return { status: 'invalid', detail: 'This stored mix is damaged.' };
        return { status: 'ok', state: parsed.data, views: Math.max(0, Math.round(doc.views ?? 0)), storage: 'mongo' };
      },
      () => ({ status: 'unavailable', detail: 'The mix database is not reachable right now. Try again in a minute.' }),
    );
  }

  async getCachedAnalysis(key: string): Promise<CachedAnalysis | undefined> {
    const local = memoryCache.get(key);
    if (local) return local;
    return this.withDb(
      async (db) => {
        const doc = await db.collection<CacheDoc>('cache').findOne({ _id: key, expiresAt: { $gt: new Date(this.now()) } });
        const parsed = CachedAnalysisSchema.safeParse(doc?.value);
        if (!parsed.success) return undefined;
        memoryCache.set(key, parsed.data);
        return parsed.data;
      },
      () => undefined,
    );
  }

  async setCachedAnalysis(key: string, value: CachedAnalysis): Promise<void> {
    memoryCache.set(key, value);
    await this.withDb(
      async (db) => {
        await db
          .collection<CacheDoc>('cache')
          .updateOne({ _id: key }, { $set: { value, expiresAt: new Date(this.now() + ANALYSIS_CACHE_TTL_MS) } }, { upsert: true });
      },
      () => undefined,
    );
  }

  async hitRateLimit(policy: RateLimitPolicy, clientKey: string): Promise<RateLimitResult> {
    if (!policy.shared) return memoryLimiter.hit(clientKey, policy);
    const t = this.now();
    const win = fixedWindow(t, policy.windowMs);
    const _id = `${policy.name}:${clientKey}:${win.index}`;
    const bump = (db: Db) =>
      db.collection<RateDoc>('ratelimits').findOneAndUpdate(
        { _id },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(win.end + 60_000) } },
        { upsert: true, returnDocument: 'after' },
      );
    return this.withDb(
      async (db) => {
        let doc: RateDoc | null;
        try {
          doc = await bump(db);
        } catch (err) {
          // Two first requests in a window can race on the upsert; the retry finds the document.
          if (!isDuplicateKey(err)) throw err;
          doc = await bump(db);
        }
        return fixedWindowResult(doc?.count ?? 1, policy.limit, t, policy.windowMs);
      },
      () => memoryLimiter.hit(clientKey, policy),
    );
  }
}
