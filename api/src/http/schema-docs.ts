/**
 * Helpers that add OpenAPI-only details (descriptions, response headers, error responses) to
 * route schemas. Fastify ignores these keys when validating and serializing.
 */
import { Type } from 'typebox';
import { ApiErrorSchema } from '@contacts/shared';

const ERROR_DESCRIPTIONS: Record<number, string> = {
  400: 'INVALID_REQUEST: malformed JSON, query parameter, path id or header',
  401: 'UNAUTHENTICATED (no or expired session) or INVALID_CREDENTIALS (login)',
  404: 'NOT_FOUND',
  409: 'DUPLICATE_EMAIL: another contact already uses this email',
  412: 'VERSION_CONFLICT: If-Match is stale. `details.currentVersion` and the ETag header give the current version',
  413: 'PAYLOAD_TOO_LARGE: body over 16 KB',
  415: 'UNSUPPORTED_MEDIA_TYPE: body must be application/json',
  422: 'VALIDATION_FAILED: `details` lists every invalid field',
  428: 'PRECONDITION_REQUIRED: If-Match header missing',
  429: 'RATE_LIMITED: see the Retry-After header',
  500: 'INTERNAL_ERROR: details are logged under the correlation id',
};

/** Error responses for the given status codes (500 is always added), all with the ApiError body. */
export function errorResponses(...codes: number[]) {
  return Object.fromEntries(
    [...codes, 500].map((code) => [
      code,
      { ...ApiErrorSchema, description: ERROR_DESCRIPTIONS[code] },
    ]),
  ) as Record<number, typeof ApiErrorSchema>;
}

/** Adds a description and documented response headers to a response schema. */
export function described<T extends object>(
  schema: T,
  description: string,
  headers?: Record<string, { type: 'string' | 'integer'; description: string }>,
): T {
  return { ...schema, description, ...(headers && { headers }) };
}

export const ETAG_HEADER = {
  ETag: { type: 'string', description: 'Current version, e.g. `"3"`. Send it back in If-Match.' },
} as const;

export const NO_CONTENT = { type: 'null', description: 'No content' } as const;

export const IfMatchHeadersSchema = (required: boolean) =>
  Type.Object({
    'if-match': Type.Optional(
      Type.String({
        description: required
          ? 'Required. The ETag from your last read, e.g. `"3"`.'
          : 'Optional. If present, the contact is deleted only if it is still this version.',
      }),
    ),
  });

export const COOKIE_SECURITY = [{ cookieAuth: [] }];
