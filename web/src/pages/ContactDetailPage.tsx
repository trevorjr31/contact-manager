import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { isApiError } from '../api/client';
import { useContact, useDeleteContact } from '../api/contacts';
import { useNotify } from '../components/notify';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ErrorState } from '../components/ErrorState';
import { usePageTitle } from '../components/usePageTitle';
import { formatDateTime, fullName } from '../contacts/format';
import { lastListUrl } from '../contacts/listParams';
import { NotFoundPage } from './NotFoundPage';

export function ContactDetailPage() {
  const { id = '' } = useParams();
  const contact = useContact(id);
  const del = useDeleteContact(id);
  const navigate = useNavigate();
  const notify = useNotify();
  const [confirming, setConfirming] = useState(false);
  const [deleteProblem, setDeleteProblem] = useState<string | null>(null);
  usePageTitle(contact.data ? fullName(contact.data) : 'Contact');
  const back = lastListUrl();

  if (contact.isPending) return <p aria-busy="true">Loading…</p>;
  if (contact.isError) {
    if (
      isApiError(contact.error) &&
      (contact.error.status === 404 || contact.error.status === 400)
    ) {
      return <NotFoundPage what="contact" />;
    }
    return <ErrorState error={contact.error} onRetry={() => void contact.refetch()} />;
  }
  const c = contact.data;

  const onConfirmDelete = () => {
    if (del.isPending) return;
    del.mutate(c.version, {
      onSuccess: () => {
        notify(`${fullName(c)} was deleted.`);
        void navigate(back, { replace: true });
      },
      onError: (err) => {
        setConfirming(false);
        if (isApiError(err) && err.status === 412) {
          // It changed after the user opened it. Show the latest version and let them decide again.
          setDeleteProblem(
            'This contact was changed by someone else after you opened it. Check the latest details below before deleting.',
          );
          void contact.refetch();
        } else if (isApiError(err) && err.status === 404) {
          notify(`${fullName(c)} had already been deleted.`, 'info');
          void navigate(back, { replace: true });
        } else {
          setDeleteProblem(
            `${isApiError(err) ? err.message : 'Something went wrong.'}${isApiError(err) && err.correlationId ? ` (Reference: ${err.correlationId})` : ''}`,
          );
        }
      },
    });
  };

  return (
    <>
      <Link to={back} className="back-link">
        ← Back to contacts
      </Link>
      <div className="page-head">
        <h1>{fullName(c)}</h1>
        <div className="form__actions">
          <Link to={`/contacts/${c.id}/edit`} className="btn btn--primary">
            Edit
          </Link>
          <button
            type="button"
            className="btn btn--danger"
            onClick={() => {
              setDeleteProblem(null);
              setConfirming(true);
            }}
          >
            Delete
          </button>
        </div>
      </div>

      {deleteProblem && (
        <div className="alert alert--warn" role="alert">
          {deleteProblem}
        </div>
      )}

      <div className="card">
        <dl className="details">
          <dt>Email</dt>
          <dd>
            <a href={`mailto:${c.email}`}>{c.email}</a>
          </dd>
          <dt>Phone</dt>
          <dd>
            {c.phone ? (
              <a href={`tel:${c.phone}`}>{c.phone}</a>
            ) : (
              <span className="muted">Not set</span>
            )}
          </dd>
          <dt>Tags</dt>
          <dd>
            {c.tags.length ? (
              <ul className="tags">
                {c.tags.map((t) => (
                  <li key={t} className="tag">
                    {t}
                  </li>
                ))}
              </ul>
            ) : (
              <span className="muted">None</span>
            )}
          </dd>
          <dt>Added</dt>
          <dd>
            <time dateTime={c.createdAt}>{formatDateTime(c.createdAt)}</time>
          </dd>
          <dt>Last updated</dt>
          <dd>
            <time dateTime={c.updatedAt}>{formatDateTime(c.updatedAt)}</time>
          </dd>
        </dl>
      </div>

      <ConfirmDialog
        open={confirming}
        title={`Delete ${fullName(c)}?`}
        confirmLabel="Delete contact"
        danger
        busy={del.isPending}
        onConfirm={onConfirmDelete}
        onCancel={() => setConfirming(false)}
      >
        <p>This permanently removes the contact. It can't be undone.</p>
      </ConfirmDialog>
    </>
  );
}
