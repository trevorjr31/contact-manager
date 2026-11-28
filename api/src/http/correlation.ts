import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { CORRELATION_HEADER } from '@contacts/shared';

/** An incoming id is trusted only if it's short and plain, so it can't inject into logs or headers. */
const SAFE_ID = /^[A-Za-z0-9._:-]{1,64}$/;

/**
 * Fastify's request id doubles as the correlation id. A valid incoming
 * `x-correlation-id` (from a gateway or the browser) is reused, so one id
 * follows a request across systems. Otherwise a UUID is generated. The id
 * appears on every log line for the request, in the response header, and in
 * every error body.
 */
export function genReqId(req: IncomingMessage): string {
  const incoming = req.headers[CORRELATION_HEADER];
  return typeof incoming === 'string' && SAFE_ID.test(incoming) ? incoming : randomUUID();
}
