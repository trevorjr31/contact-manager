import { LogController, type FastifyReply, type FastifyRequest } from 'fastify';
import { stdTimeFunctions, type LoggerOptions } from 'pino';
import { API_PREFIX } from '@contacts/shared';
import type { Config } from '../config.js';

/**
 * Never logged, wherever they turn up in a log object. A safety net: the access log below
 * already leaves out headers and bodies, but an error object or a future log call might not.
 */
export const LOG_REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  // `*.x` only matches one level down (`body.password`), so top-level keys are listed too.
  'password',
  'passwordHash',
  'token',
  '*.password',
  '*.passwordHash',
  '*.token',
];

/** pino level → Google Cloud Logging severity. */
const SEVERITY: Record<string, string> = {
  trace: 'DEBUG',
  debug: 'DEBUG',
  info: 'INFO',
  warn: 'WARNING',
  error: 'ERROR',
  fatal: 'CRITICAL',
};

/**
 * Logger settings shared by the server and the CLIs.
 *  - development: pretty, colourised output
 *  - everywhere else: one JSON object per line in the shape Google Cloud Logging reads natively.
 *    `severity` sets the log level shown in the console (pino's numeric `level` alone would
 *    show as DEFAULT), `message` is the summary line, and `time` is an ISO timestamp.
 */
export function loggerOptions(config: Pick<Config, 'nodeEnv' | 'logLevel'>): LoggerOptions {
  const base = {
    level: config.logLevel,
    redact: { paths: LOG_REDACT_PATHS, censor: '[redacted]' },
  };
  if (config.nodeEnv === 'development') {
    return {
      ...base,
      transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss' } },
    };
  }
  return {
    ...base,
    messageKey: 'message',
    timestamp: stdTimeFunctions.isoTime,
    formatters: {
      level: (label, number) => ({ severity: SEVERITY[label] ?? 'DEFAULT', level: number }),
    },
  };
}

/**
 * One structured access-log line per request, instead of Fastify's default two:
 *   { correlationId, method, route, path, statusCode, responseTime, userId }
 *  - `path` has no query string, because `?q=` holds search terms (names, emails),
 *    which are personal data. `route` is the matched pattern, useful for grouping
 *    (`/api/contacts/:id`).
 *  - 5xx responses log at `error`. Everything else, including expected 4xx like 401
 *    and 422, logs at `info`, so alerts on `error` mean something.
 *  - Health probes aren't logged. Orchestrators call them every few seconds.
 */
export class AccessLogController extends LogController {
  constructor() {
    super({
      requestIdLogLabel: 'correlationId',
      disableRequestLogging: (req) => req.url.startsWith(`${API_PREFIX}/health`),
    });
  }

  override incomingRequest(): void {
    // Folded into requestCompleted.
  }

  override requestCompleted(
    error: Error | null | undefined,
    request: FastifyRequest,
    reply: FastifyReply,
  ): void {
    if (this.isLogDisabled(request)) return;
    const entry = {
      method: request.method,
      route: request.routeOptions.url,
      path: request.url.split('?')[0],
      statusCode: reply.statusCode,
      responseTime: Math.round(reply.elapsedTime),
      userId: (request.user as { sub?: string } | null | undefined)?.sub,
      ...(error && { err: error }),
    };
    if (error || reply.statusCode >= 500) reply.log.error(entry, 'request failed');
    else reply.log.info(entry, 'request completed');
  }
}
