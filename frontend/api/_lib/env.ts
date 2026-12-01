/**
 * Server configuration from process.env. Every secret is optional: without
 * GROQ_API_KEY the heuristic engine answers; without MONGODB_URI the API is
 * stateless (mix ids carry their own state, cache and rate limits live in
 * memory). Values are never logged or returned.
 */
export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
export const DEFAULT_GROQ_FALLBACK_MODEL = 'qwen/qwen3.8-27b';
export const DEFAULT_LEGACY_BASE = 'https://text-mooddj.onrender.com';
export const DEFAULT_MONGODB_DB = 'textmooddj';

const read = (name: string): string | undefined => {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
};

export type ServerConfig = {
  groqKey: string | undefined;
  groqModel: string;
  groqFallbackModel: string;
  mongoConfigured: boolean;
  mongoUri: string | undefined;
  mongoDb: string;
  legacyBase: string;
};

export function getConfig(): ServerConfig {
  const mongoUri = read('MONGODB_URI');
  return {
    groqKey: read('GROQ_API_KEY'),
    groqModel: read('GROQ_MODEL') ?? DEFAULT_GROQ_MODEL,
    groqFallbackModel: read('GROQ_FALLBACK_MODEL') ?? DEFAULT_GROQ_FALLBACK_MODEL,
    mongoConfigured: !!mongoUri,
    mongoUri,
    mongoDb: read('MONGODB_DB') ?? DEFAULT_MONGODB_DB,
    legacyBase: (read('LEGACY_API_BASE') ?? DEFAULT_LEGACY_BASE).replace(/\/+$/, ''),
  };
}
