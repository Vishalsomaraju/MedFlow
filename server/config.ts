export interface ServerConfig {
  readonly port: number;
  readonly allowedOrigins: readonly string[];
  readonly geminiApiKey: string | null;
  readonly geminiModel: string;
  readonly geminiTimeoutMs: number;
  readonly trustProxy: boolean | number;
  readonly rateLimitMax: number;
  readonly rateLimitWindowMs: number;
}

function parseAllowedOrigins(env: NodeJS.ProcessEnv): readonly string[] {
  const raw = env.ALLOWED_ORIGINS ?? env.ALLOWED_ORIGIN ?? 'http://localhost:5173';
  const list = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '*');
  return list.length > 0 ? list : ['http://localhost:5173'];
}

function parsePositiveInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) return fallback;
  return n;
}

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const rawKey = env.GEMINI_API_KEY?.trim() ?? '';
  const geminiApiKey =
    rawKey.length > 0 && rawKey !== 'your_gemini_api_key_here' ? rawKey : null;

  const rawTrust = env.TRUST_PROXY?.trim().toLowerCase();
  const trustProxy = rawTrust === '1' || rawTrust === 'true' ? 1 : false;

  return {
    port: parsePositiveInt(env.PORT, 3001, 1, 65535),
    allowedOrigins: parseAllowedOrigins(env),
    geminiApiKey,
    geminiModel: env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
    geminiTimeoutMs: parsePositiveInt(env.GEMINI_TIMEOUT_MS, 5000, 200, 15000),
    trustProxy,
    rateLimitMax: parsePositiveInt(env.RATE_LIMIT_MAX, 30, 1, 1000),
    rateLimitWindowMs: parsePositiveInt(env.RATE_LIMIT_WINDOW_MS, 60_000, 1000, 3_600_000),
  };
}
