/**
 * Configuration comes only from environment variables (12-factor). The app
 * refuses to start if a value is invalid, rather than failing later.
 */
export interface Config {
  nodeEnv: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  mongoUrl: string;
  /** HMAC key for session JWTs (HS256). At least 32 characters; required in production. */
  jwtSecret: string;
  /** Session lifetime, for both the JWT `exp` and the cookie's Max-Age. */
  sessionTtlSeconds: number;
  /** `Secure` cookie flag. On by default in production; off for plain-http localhost in dev. */
  cookieSecure: boolean;
  /** Login attempts allowed per client IP per minute. */
  loginRateLimitPerMinute: number;
  /** Serve the OpenAPI document and Swagger UI. On by default outside production. */
  apiDocsEnabled: boolean;
  /**
   * Folder holding the built web UI (index.html + assets). When set, the API serves it on the
   * same origin, as it does in the Docker image. Unset in dev, where Vite serves the UI.
   */
  staticDir: string | undefined;
  /**
   * Fastify `trustProxy`: which proxies' X-Forwarded-For to believe for the client IP. Behind a
   * load balancer this must be set, or every request appears to come from the LB, and the login
   * rate limit would throttle everyone together. `false` | `true` | hop count | comma-separated IPs/CIDRs.
   */
  trustProxy: boolean | number | string;
}

const NODE_ENVS = ['development', 'test', 'production'] as const;
const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
/** Used only outside production, so local dev and tests work with no setup. */
const DEV_JWT_SECRET = 'dev-only-insecure-jwt-secret-do-not-use-in-production';

function oneOf<T extends string>(name: string, value: string, allowed: readonly T[]): T {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error(`Invalid ${name}="${value}"; expected one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

function int(name: string, raw: string | undefined, fallback: number, min: number, max: number) {
  const value = raw === undefined || raw === '' ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Invalid ${name}="${raw}"; expected an integer from ${min} to ${max}`);
  }
  return value;
}

function bool(name: string, raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw === '') return fallback;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error(`Invalid ${name}="${raw}"; expected true or false`);
}

function trustProxy(raw: string | undefined): boolean | number | string {
  if (raw === undefined || raw === '' || raw === 'false') return false;
  if (raw === 'true') return true;
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw; // IPs / CIDRs, passed to Fastify as-is
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nodeEnv = oneOf('NODE_ENV', env.NODE_ENV ?? 'development', NODE_ENVS);
  const isProd = nodeEnv === 'production';

  const jwtSecret = env.JWT_SECRET || (isProd ? '' : DEV_JWT_SECRET);
  if (jwtSecret.length < 32) {
    throw new Error(
      isProd
        ? 'JWT_SECRET is required in production and must be at least 32 characters'
        : 'JWT_SECRET must be at least 32 characters',
    );
  }

  return {
    nodeEnv,
    host: env.HOST ?? '0.0.0.0',
    port: int('PORT', env.PORT, 3000, 0, 65535),
    logLevel: oneOf('LOG_LEVEL', env.LOG_LEVEL ?? 'info', LOG_LEVELS),
    mongoUrl: env.MONGO_URL ?? 'mongodb://localhost:27017/contacts',
    jwtSecret,
    sessionTtlSeconds: int('SESSION_TTL_SECONDS', env.SESSION_TTL_SECONDS, 3600, 60, 7 * 86400),
    cookieSecure: bool('COOKIE_SECURE', env.COOKIE_SECURE, isProd),
    apiDocsEnabled: bool('API_DOCS_ENABLED', env.API_DOCS_ENABLED, !isProd),
    staticDir: env.STATIC_DIR || undefined,
    trustProxy: trustProxy(env.TRUST_PROXY),
    loginRateLimitPerMinute: int(
      'LOGIN_RATE_LIMIT_PER_MINUTE',
      env.LOGIN_RATE_LIMIT_PER_MINUTE,
      10,
      1,
      10_000,
    ),
  };
}
