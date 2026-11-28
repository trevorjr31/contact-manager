import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Contact, ContactInput } from '@contacts/shared';
import { isApiError } from '../api/client';
import { fetchLatestContact, useContact, useUpdateContact } from '../api/contacts';
import { useNotify } from '../components/notify';
import { ErrorState } from '../components/ErrorState';
import { usePageTitle } from '../components/usePageTitle';
import { ContactForm } from '../contacts/ContactForm';
import { changedFields, FIELD_LABELS, toContactInput, toFormValues } from '../contacts/form';
import { useContactForm } from '../contacts/useContactForm';
import { fullName } from '../contacts/format';
import { NotFoundPage } from './NotFoundPage';

export function ContactEditPage() {
  const { id = '' } = useParams();
  const contact = useContact(id);
  usePageTitle(contact.data ? `Edit ${fullName(contact.data)}` : 'Edit contact');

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
  // Keyed by id, so moving to another contact starts a fresh form. A background refetch of the
  // same contact does NOT reset what the user is typing.
  return <EditForm key={contact.data.id} contact={contact.data} />;
}

type Conflict = { kind: 'changed'; latest: Contact } | { kind: 'deleted' };

function EditForm({ contact }: { contact: Contact }) {
  const id = contact.id;
  const update = useUpdateContact(id);
  const navigate = useNavigate();
  const notify = useNotify();
  const allowLeaveRef = useRef(false);

  // The version this edit is based on. If-Match sends it; it moves forward only when the user
  // deliberately accepts or overrides someone else's newer version.
  const [base, setBase] = useState(contact);
  const form = useContactForm(toFormValues(contact));
  const [conflict, setConflict] = useState<Conflict | null>(null);

  const save = (input: ContactInput, version: number) =>
    update.mutate(
      { input, version },
      {
        onSuccess: (saved) => {
          allowLeaveRef.current = true;
          notify(`${fullName(saved)} was saved.`);
          void navigate(`/contacts/${id}`);
        },
        onError: async (err) => {
          if (isApiError(err) && err.status === 412) {
            // Someone else saved first. Fetch their version so the user can see what changed and choose.
            try {
              setConflict({ kind: 'changed', latest: await fetchLatestContact(id) });
            } catch (e) {
              if (isApiError(e) && e.status === 404) setConflict({ kind: 'deleted' });
              else form.showSubmitError(e);
            }
          } else if (isApiError(err) && err.status === 404) {
            setConflict({ kind: 'deleted' });
          } else {
            form.showSubmitError(err);
          }
        },
      },
    );

  let banner = null;
  if (conflict?.kind === 'deleted') {
    banner = (
      <div className="alert alert--error" role="alert">
        <h2>This contact has been deleted</h2>
        <p>Someone deleted it while you were editing, so your changes can't be saved.</p>
        <Link to="/contacts">Back to contacts</Link>
      </div>
    );
  } else if (conflict?.kind === 'changed') {
    const theirs = toFormValues(conflict.latest);
    const fields = changedFields(toFormValues(base), theirs);
    banner = (
      <div className="alert alert--warn" role="alert">
        <h2>Someone else changed this contact</h2>
        <p>
          It was updated while you were editing
          {fields.length > 0 ? '. Their changes:' : ', but none of the fields shown here changed.'}
        </p>
        {fields.length > 0 && (
          <ul>
            {fields.map((f) => (
              <li key={f}>
                <strong>{FIELD_LABELS[f]}:</strong> {theirs[f] || <em>(empty)</em>}
              </li>
            ))}
          </ul>
        )}
        <div className="alert__actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setBase(conflict.latest);
              form.reset(theirs);
              setConflict(null);
            }}
          >
            Discard mine, use theirs
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={update.isPending}
            onClick={() => {
              const latest = conflict.latest;
              setBase(latest);
              setConflict(null);
              save(toContactInput(form.values), latest.version);
            }}
          >
            Overwrite with mine
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <Link to={`/contacts/${id}`} className="back-link">
        ← Back to {fullName(contact)}
      </Link>
      <h1>Edit contact</h1>
      <div className="card">
        <ContactForm
          form={form}
          submitLabel="Save changes"
          pending={update.isPending}
          cancelTo={`/contacts/${id}`}
          allowLeaveRef={allowLeaveRef}
          disabled={conflict?.kind === 'deleted'}
          banner={banner}
          onValidSubmit={(input) => {
            if (conflict) return; // the user must resolve the conflict first
            save(input, base.version);
          }}
        />
      </div>
    </>
  );
}
