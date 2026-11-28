import { useEffect, useId, useState } from 'react';
import { Link, useLocation } from 'react-router';
import type { ContactSortField, SortOrder } from '@contacts/shared';
import { SEARCH_MAX } from '@contacts/shared';
import { useContactList } from '../api/contacts';
import { ErrorState } from '../components/ErrorState';
import { Pagination } from '../components/Pagination';
import { usePageTitle } from '../components/usePageTitle';
import { formatDate, fullName } from '../contacts/format';
import { rememberListUrl, useListParams } from '../contacts/listParams';

const SEARCH_DEBOUNCE_MS = 300;

const SORT_OPTIONS: { value: `${ContactSortField}:${SortOrder}`; label: string }[] = [
  { value: 'lastName:asc', label: 'Last name (A–Z)' },
  { value: 'lastName:desc', label: 'Last name (Z–A)' },
  { value: 'firstName:asc', label: 'First name (A–Z)' },
  { value: 'firstName:desc', label: 'First name (Z–A)' },
  { value: 'email:asc', label: 'Email (A–Z)' },
  { value: 'updatedAt:desc', label: 'Recently updated' },
  { value: 'createdAt:desc', label: 'Recently added' },
  { value: 'createdAt:asc', label: 'Oldest first' },
];

/** Dates sort newest first when you first click them; text sorts A–Z. */
const DEFAULT_ORDER: Record<ContactSortField, SortOrder> = {
  lastName: 'asc',
  firstName: 'asc',
  email: 'asc',
  createdAt: 'desc',
  updatedAt: 'desc',
};

export function ContactListPage() {
  usePageTitle('All contacts');
  const location = useLocation();
  const { params, update } = useListParams();
  const list = useContactList(params);
  const searchId = useId();

  // Detail and form pages link back to exactly this view.
  useEffect(() => rememberListUrl(location.pathname + location.search), [location]);

  // The search box shows what's typed right away, and the URL (and so the query) follows after a
  // short pause. If the URL's q changes some other way (Back/Forward), the box follows it.
  const urlQ = params.q ?? '';
  const [text, setText] = useState(urlQ);
  const [syncedQ, setSyncedQ] = useState(urlQ);
  if (urlQ !== syncedQ) {
    setSyncedQ(urlQ);
    setText(urlQ);
  }
  useEffect(() => {
    if (text.trim() === urlQ) return;
    const timer = setTimeout(
      () => update({ q: text.trim() || undefined, page: 1 }, { replace: true }),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [text, urlQ, update]);

  // A page past the end (e.g. after deletes, or an old link) moves to the last real page.
  const totalPages = list.data?.totalPages ?? 0;
  useEffect(() => {
    if (totalPages > 0 && params.page > totalPages) update({ page: totalPages }, { replace: true });
  }, [params.page, totalPages, update]);

  const setSort = (sort: ContactSortField, order: SortOrder) => update({ sort, order, page: 1 });
  const onHeaderSort = (field: ContactSortField) =>
    setSort(
      field,
      params.sort === field ? (params.order === 'asc' ? 'desc' : 'asc') : DEFAULT_ORDER[field],
    );

  const data = list.data;
  const searching = Boolean(params.q);

  return (
    <>
      <div className="page-head">
        <h1>Contacts</h1>
        <Link to="/contacts/new" className="btn btn--primary">
          <span aria-hidden="true">+</span> Add contact
        </Link>
      </div>

      <div className="toolbar" role="search">
        <label className="toolbar__search" htmlFor={searchId}>
          Search
          <input
            id={searchId}
            type="search"
            className="input"
            placeholder="Name or email"
            maxLength={SEARCH_MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
          />
        </label>
        <label>
          Sort by
          <select
            className="select"
            value={`${params.sort}:${params.order}`}
            onChange={(e) => {
              const [sort, order] = e.target.value.split(':') as [ContactSortField, SortOrder];
              setSort(sort, order);
            }}
          >
            {!SORT_OPTIONS.some((o) => o.value === `${params.sort}:${params.order}`) && (
              <option value={`${params.sort}:${params.order}`}>
                {params.sort} ({params.order})
              </option>
            )}
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Screen readers hear the result count when it changes. */}
      <p className="visually-hidden" role="status">
        {data ? `${data.total} ${data.total === 1 ? 'contact' : 'contacts'} found` : ''}
      </p>

      {list.isPending ? (
        <LoadingTable />
      ) : list.isError && !data ? (
        <ErrorState
          error={list.error}
          title="Couldn't load contacts"
          onRetry={() => void list.refetch()}
        />
      ) : data && data.total === 0 ? (
        searching ? (
          <div className="state">
            <h2 className="state__title">No contacts match “{params.q}”</h2>
            <p className="muted">Search matches the start of a first name, last name or email.</p>
            <button type="button" className="btn" onClick={() => update({ q: undefined, page: 1 })}>
              Clear search
            </button>
          </div>
        ) : (
          <div className="state">
            <h2 className="state__title">No contacts yet</h2>
            <p className="muted">Contacts you add will appear here.</p>
            <Link to="/contacts/new" className="btn btn--primary">
              Add your first contact
            </Link>
          </div>
        )
      ) : data ? (
        <>
          <div className="table-wrap" aria-busy={list.isFetching}>
            <table className="table">
              <caption className="visually-hidden">
                Contacts, sorted by{' '}
                {SORT_OPTIONS.find((o) => o.value === `${params.sort}:${params.order}`)?.label ??
                  params.sort}
              </caption>
              <thead>
                <tr>
                  <SortHeader field="lastName" label="Name" params={params} onSort={onHeaderSort} />
                  <SortHeader field="email" label="Email" params={params} onSort={onHeaderSort} />
                  <th scope="col">Phone</th>
                  <th scope="col">Tags</th>
                  <SortHeader
                    field="updatedAt"
                    label="Updated"
                    params={params}
                    onSort={onHeaderSort}
                  />
                </tr>
              </thead>
              <tbody>
                {data.items.map((c) => (
                  <tr key={c.id}>
                    <td className="cell-name">
                      <Link to={`/contacts/${c.id}`}>{fullName(c)}</Link>
                    </td>
                    <td className="cell-email" data-label="Email">
                      {c.email}
                    </td>
                    <td data-label="Phone">{c.phone ?? <span className="muted">—</span>}</td>
                    <td data-label="Tags">
                      {c.tags.length ? (
                        <ul className="tags">
                          {c.tags.map((t) => (
                            <li key={t} className="tag">
                              {t}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td data-label="Updated">
                      <time dateTime={c.updatedAt}>{formatDate(c.updatedAt)}</time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            totalPages={data.totalPages}
            onPage={(page) => update({ page })}
            onPageSize={(pageSize) => update({ pageSize, page: 1 })}
          />
        </>
      ) : null}
    </>
  );
}

function SortHeader({
  field,
  label,
  params,
  onSort,
}: {
  field: ContactSortField;
  label: string;
  params: { sort: ContactSortField; order: SortOrder };
  onSort(field: ContactSortField): void;
}) {
  const active = params.sort === field;
  const ariaSort = active ? (params.order === 'asc' ? 'ascending' : 'descending') : 'none';
  return (
    <th scope="col" aria-sort={ariaSort}>
      <button type="button" className="sort-btn" onClick={() => onSort(field)}>
        {label}
        <span aria-hidden="true">{active ? (params.order === 'asc' ? '▲' : '▼') : '↕'}</span>
      </button>
    </th>
  );
}

function LoadingTable() {
  return (
    <div className="table-wrap" aria-busy="true">
      <span className="visually-hidden">Loading contacts…</span>
      <table className="table" aria-hidden="true">
        <tbody>
          {Array.from({ length: 6 }, (_, i) => (
            <tr key={i}>
              <td>
                <span className="skeleton" />
              </td>
              <td>
                <span className="skeleton" />
              </td>
              <td>
                <span className="skeleton" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
