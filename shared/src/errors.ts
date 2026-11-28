/** Every non-2xx API response uses this body shape. */
export interface ApiErrorBody {
  /** Stable, machine-readable code, e.g. `VALIDATION_FAILED`, `CONFLICT`. */
  code: string;
  /** Human-readable summary; safe to show to users. */
  message: string;
  /** Optional structured detail, e.g. per-field validation errors. */
  details?: unknown;
  /** Matches the `x-correlation-id` response header and the server log line. */
  correlationId: string;
}
