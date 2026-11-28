import { API_PREFIX, type ApiErrorBody, type FieldIssue } from '@contacts/shared';

/**
 * Every failed request becomes an ApiError: an HTTP error (with the API's
 * `{ code, message, details, correlationId }` body) or a network failure
 * (status 0). UI code branches on `status` and `code`, and shows `message`.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly correlationId: string | undefined;

  constructor(status: number, body: Partial<ApiErrorBody>) {
    super(body.message ?? 'Something went wrong.');
    this.name = 'ApiError';
    this.status = status;
    this.code = body.code ?? 'UNKNOWN';
    this.details = body.details;
    this.correlationId = body.correlationId;
  }

  /** `details` as a field → message map, for 422 VALIDATION_FAILED and 409 DUPLICATE_EMAIL. */
  fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    return Object.fromEntries(
      (this.details as FieldIssue[]).map((d) => [d.field.split('.')[0] ?? d.field, d.message]),
    );
  }
}

export const isApiError = (err: unknown): err is ApiError => err instanceof ApiError;

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Sent as `If-Match: "<version>"` for optimistic concurrency. */
  ifMatchVersion?: number;
  signal?: AbortSignal | undefined;
}

export async function apiRequest<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.ifMatchVersion !== undefined) headers['if-match'] = `"${opts.ifMatchVersion}"`;

  let res: Response;
  try {
    res = await fetch(`${API_PREFIX}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      // The session cookie is same-origin and httpOnly. The browser attaches it; JS never sees it.
      credentials: 'same-origin',
      ...(opts.body !== undefined && { body: JSON.stringify(opts.body) }),
      ...(opts.signal && { signal: opts.signal }),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, {
      code: 'NETWORK_ERROR',
      message: "Can't reach the server. Check your connection and try again.",
    });
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = undefined;
  }
  if (!res.ok) {
    const body = data as Partial<ApiErrorBody> | undefined;
    if (body?.code) throw new ApiError(res.status, body);
    // No API error body: the request never reached the API (a proxy or load balancer answered).
    throw new ApiError(
      res.status,
      res.status >= 502 && res.status <= 504
        ? {
            code: 'SERVER_UNAVAILABLE',
            message: "The server isn't available right now. Please try again in a moment.",
          }
        : { code: 'UNKNOWN', message: `Unexpected response from the server (HTTP ${res.status}).` },
    );
  }
  return data as T;
}
