import { PAGE_SIZE_MAX } from '@contacts/shared';

const PAGE_SIZES = [10, 20, 50, PAGE_SIZE_MAX];

interface Props {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPage(page: number): void;
  onPageSize(size: number): void;
}

export function Pagination({ page, pageSize, total, totalPages, onPage, onPageSize }: Props) {
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  return (
    <nav className="pagination" aria-label="Pagination">
      <p className="pagination__summary">
        {total === 0 ? 'No results' : `Showing ${first}–${last} of ${total}`}
      </p>
      <div className="pagination__controls">
        <label className="pagination__size">
          <span>Per page</span>
          <select
            className="select"
            value={pageSize}
            onChange={(e) => onPageSize(Number(e.target.value))}
          >
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn" onClick={() => onPage(page - 1)} disabled={page <= 1}>
          <span aria-hidden="true">← </span>Previous
        </button>
        <span className="pagination__page" aria-current="page">
          Page {Math.min(page, Math.max(totalPages, 1))} of {Math.max(totalPages, 1)}
        </span>
        <button
          type="button"
          className="btn"
          onClick={() => onPage(page + 1)}
          disabled={page >= totalPages}
        >
          Next<span aria-hidden="true"> →</span>
        </button>
      </div>
    </nav>
  );
}
