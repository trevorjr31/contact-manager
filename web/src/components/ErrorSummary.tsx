import { forwardRef } from 'react';

interface Props {
  errors: { field: string; label: string; message: string }[];
}

/**
 * Listed at the top of a form after a failed submit, and focused so screen readers announce it.
 * Each item links to its field (GOV.UK pattern).
 */
export const ErrorSummary = forwardRef<HTMLDivElement, Props>(function ErrorSummary(
  { errors },
  ref,
) {
  if (errors.length === 0) return null;
  return (
    <div ref={ref} className="error-summary" role="alert" tabIndex={-1}>
      <h2 className="error-summary__title">
        {errors.length === 1 ? 'There is a problem' : `There are ${errors.length} problems`}
      </h2>
      <ul>
        {errors.map((e) => (
          <li key={e.field}>
            <a
              href={`#${e.field}`}
              onClick={(ev) => {
                ev.preventDefault();
                document.querySelector<HTMLInputElement>(`[name="${e.field}"]`)?.focus();
              }}
            >
              {e.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
});
