/**
 * Server configuration from process.env. Every secret is optional: without
 * GROQ_API_KEY the heuristic engine answers; without MONGODB_URI the API is
 * stateless. Values are never logged or returned.
 */
export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
export const DEFAULT_GROQ_FALLBACK_MODEL = 'qwen/qwen3.8-27b';
export const DEFAULT_LEGACY_BASE = 'https://text-mooddj.onrender.com';

const read = (name: string): string | undefined => {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
};

export type ServerConfig = {
  groqKey: string | undefined;
  groqModel: string;
  groqFallbackModel: string;
  mongoConfigured: boolean;
  legacyBase: string;
};

export function getConfig(): ServerConfig {
  return {
    groqKey: read('GROQ_API_KEY'),
    groqModel: read('GROQ_MODEL') ?? DEFAULT_GROQ_MODEL,
    groqFallbackModel: read('GROQ_FALLBACK_MODEL') ?? DEFAULT_GROQ_FALLBACK_MODEL,
    mongoConfigured: !!read('MONGODB_URI'),
    legacyBase: (read('LEGACY_API_BASE') ?? DEFAULT_LEGACY_BASE).replace(/\/+$/, ''),
  };
}
