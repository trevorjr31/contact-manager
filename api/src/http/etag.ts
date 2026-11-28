import { ERROR_CODES } from '@contacts/shared';
import { HttpError } from './http-error.js';

/**
 * The contact's `version` is its ETag: a strong validator, because the JSON
 * representation is completely determined by the version.
 */
export function etagFor(version: number): string {
  return `"${version}"`;
}

const STRONG_ETAG = /^"(\d{1,9})"$/;

/**
 * Parses `If-Match` into an expected version. Returns `undefined` if the header is absent.
 * Supported: a single strong ETag, as returned by this API. Not supported, and rejected with
 * 400 instead of silently mismatching: `*`, lists of ETags, and weak `W/` tags (RFC 9110
 * If-Match compares strongly, so a weak tag could never match).
 */
export function parseIfMatch(header: string | string[] | undefined): number | undefined {
  if (header === undefined) return undefined;
  const value = Array.isArray(header) ? header.join(',') : header;
  const match = STRONG_ETAG.exec(value.trim());
  if (!match) {
    throw new HttpError(
      400,
      ERROR_CODES.INVALID_REQUEST,
      'If-Match must be a single ETag exactly as returned by this API, e.g. "3"',
      [{ field: 'header.if-match', message: 'must be a single strong ETag' }],
    );
  }
  return Number(match[1]);
}
