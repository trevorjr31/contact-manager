import { isApiError } from '../api/client';

/** The "unexpected error" state: a plain-language message, a retry button, and a reference for support. */
export function ErrorState({
  error,
  onRetry,
  title = "Couldn't load this",
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
}) {
  const message = isApiError(error) ? error.message : 'Something went wrong.';
  const ref = isApiError(error) ? error.correlationId : undefined;
  return (
    <div className="state state--error" role="alert">
      <h2 className="state__title">{title}</h2>
      <p>{message}</p>
      {ref && (
        <p className="muted small">
          Reference: <code>{ref}</code>
        </p>
      )}
      {onRetry && (
        <button type="button" className="btn" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
