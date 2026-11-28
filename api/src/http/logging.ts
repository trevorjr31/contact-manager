import { LogController, type FastifyReply, type FastifyRequest } from 'fastify';
import { API_PREFIX } from '@contacts/shared';

/**
 * Never logged, wherever they turn up in a log object. A safety net: the access log below
 * already leaves out headers and bodies, but an error object or a future log call might not.
 */
export const LOG_REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  '*.password',
  '*.passwordHash',
  '*.token',
];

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
