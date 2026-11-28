import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ERROR_CODES, toFieldIssues, type ApiErrorBody, type ErrorCode } from '@contacts/shared';
import {
  ContactNotFoundError,
  DuplicateEmailError,
  VersionConflictError,
} from '../contacts/errors.js';
import { etagFor } from './etag.js';
import { HttpError } from './http-error.js';

export { HttpError };

interface Mapped {
  status: number;
  code: ErrorCode;
  message: string;
  details?: unknown;
  headers?: Record<string, string>;
}

const CONTEXT_PREFIX: Record<string, string> = {
  querystring: 'query',
  params: 'path',
  headers: 'header',
};

function map(err: FastifyError | Error): Mapped {
  if (err instanceof HttpError) {
    return { status: err.statusCode, code: err.code, message: err.message, details: err.details };
  }
  if (err instanceof DuplicateEmailError) {
    return {
      status: 409,
      code: ERROR_CODES.DUPLICATE_EMAIL,
      message: err.message,
      details: [{ field: 'email', message: 'is already used by another contact' }],
    };
  }
  if (err instanceof ContactNotFoundError) {
    return { status: 404, code: ERROR_CODES.NOT_FOUND, message: err.message };
  }
  if (err instanceof VersionConflictError) {
    return {
      status: 412,
      code: ERROR_CODES.VERSION_CONFLICT,
      message: 'This contact was changed by someone else. Reload it and try again.',
      details: { currentVersion: err.currentVersion },
      // Lets the client fetch the current version and retry without guessing.
      headers: { etag: etagFor(err.currentVersion) },
    };
  }

  const fe = err as FastifyError;
  if (fe.validation) {
    // A body that is well-formed JSON but breaks the rules: 422 Unprocessable Content.
    // A bad query string, path id or header: 400. The request itself is malformed.
    const isBody = fe.validationContext === 'body';
    const prefix = isBody ? undefined : CONTEXT_PREFIX[fe.validationContext ?? ''];
    return {
      status: isBody ? 422 : 400,
      code: isBody ? ERROR_CODES.VALIDATION_FAILED : ERROR_CODES.INVALID_REQUEST,
      message: isBody ? 'Some fields are invalid' : 'The request is invalid',
      details: toFieldIssues(fe.validation, prefix),
    };
  }
  if (fe.statusCode === 429) {
    // From @fastify/rate-limit, which has already set the Retry-After header.
    return {
      status: 429,
      code: ERROR_CODES.RATE_LIMITED,
      message: 'Too many attempts. Please wait a minute and try again.',
    };
  }
  if (fe.statusCode === 413) {
    return {
      status: 413,
      code: ERROR_CODES.PAYLOAD_TOO_LARGE,
      message: 'Request body is too large',
    };
  }
  if (fe.statusCode === 415) {
    return {
      status: 415,
      code: ERROR_CODES.UNSUPPORTED_MEDIA_TYPE,
      message: 'Content-Type must be application/json',
    };
  }
  if (fe.statusCode && fe.statusCode >= 400 && fe.statusCode < 500) {
    // Fastify's own client errors (malformed JSON, empty JSON body, …). Their messages are safe to show.
    return { status: 400, code: ERROR_CODES.INVALID_REQUEST, message: fe.message };
  }
  return {
    status: 500,
    code: ERROR_CODES.INTERNAL_ERROR,
    message: 'Something went wrong. Quote the correlation id if you report this.',
  };
}

export function errorHandler(err: FastifyError, req: FastifyRequest, reply: FastifyReply) {
  const m = map(err);
  if (m.status >= 500) {
    req.log.error({ err }, 'unhandled error');
  } else {
    // Expected client errors already get an access-log line with the status. The error code
    // is only interesting when debugging.
    req.log.debug({ code: m.code, status: m.status }, m.message);
  }
  const body: ApiErrorBody = {
    code: m.code,
    message: m.message,
    ...(m.details !== undefined && { details: m.details }),
    correlationId: req.id,
  };
  return reply
    .code(m.status)
    .headers(m.headers ?? {})
    .send(body);
}

export function notFoundHandler(req: FastifyRequest, reply: FastifyReply) {
  const body: ApiErrorBody = {
    code: ERROR_CODES.NOT_FOUND,
    message: `Route ${req.method} ${req.url.split('?')[0]} not found`,
    correlationId: req.id,
  };
  return reply.code(404).send(body);
}
