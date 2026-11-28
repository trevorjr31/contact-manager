import { Type, type Static } from 'typebox';

/** Stable, machine-readable error codes. Clients branch on these, not on `message`. */
export const ERROR_CODES = {
  /** 400: malformed request (bad JSON, bad query parameter, path id or header). */
  INVALID_REQUEST: 'INVALID_REQUEST',
  /** 422: well-formed body that breaks a field rule. `details` lists each field. */
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  /** 401: no session, or the session is invalid or expired. Sign in again. */
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  /** 401: login with a wrong email or password (deliberately doesn't say which). */
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  /** 404 */
  NOT_FOUND: 'NOT_FOUND',
  /** 409: email already used by another contact. */
  DUPLICATE_EMAIL: 'DUPLICATE_EMAIL',
  /** 412: If-Match doesn't match the current version. `details.currentVersion` is included. */
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  /** 428: a write that needs If-Match was sent without it. */
  PRECONDITION_REQUIRED: 'PRECONDITION_REQUIRED',
  /** 429: too many requests (login attempts). See the Retry-After header. */
  RATE_LIMITED: 'RATE_LIMITED',
  /** 413 */
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  /** 415 */
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  /** 500: details are logged under the correlation id, never sent to the client. */
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

/** One entry in `details` for VALIDATION_FAILED / INVALID_REQUEST. */
export const FieldIssueSchema = Type.Object({
  /** Dotted path, e.g. `email`, `tags.2`, `query.pageSize`. */
  field: Type.String(),
  message: Type.String(),
});
export type FieldIssue = Static<typeof FieldIssueSchema>;

/** Every non-2xx API response uses this body shape. */
export const ApiErrorSchema = Type.Object({
  code: Type.String({ description: 'Stable machine-readable code' }),
  message: Type.String({ description: 'Human-readable summary; safe to show to users' }),
  details: Type.Optional(Type.Unknown()),
  correlationId: Type.String({
    description: 'Matches the x-correlation-id response header and the server log line',
  }),
});
export type ApiErrorBody = Static<typeof ApiErrorSchema>;

export const CORRELATION_HEADER = 'x-correlation-id';
