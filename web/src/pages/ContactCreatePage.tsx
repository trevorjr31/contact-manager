import { useRef } from 'react';
import { Link, useNavigate } from 'react-router';
import { useCreateContact } from '../api/contacts';
import { useNotify } from '../components/notify';
import { usePageTitle } from '../components/usePageTitle';
import { ContactForm } from '../contacts/ContactForm';
import { EMPTY_FORM } from '../contacts/form';
import { fullName } from '../contacts/format';
import { lastListUrl } from '../contacts/listParams';
import { useContactForm } from '../contacts/useContactForm';

export function ContactCreatePage() {
  usePageTitle('Add contact');
  const form = useContactForm(EMPTY_FORM);
  const create = useCreateContact();
  const navigate = useNavigate();
  const notify = useNotify();
  const allowLeaveRef = useRef(false);
  const back = lastListUrl();

  return (
    <>
      <Link to={back} className="back-link">
        ← Back to contacts
      </Link>
      <h1>Add contact</h1>
      <div className="card">
        <ContactForm
          form={form}
          submitLabel="Add contact"
          pending={create.isPending}
          cancelTo={back}
          allowLeaveRef={allowLeaveRef}
          onValidSubmit={(input) =>
            create.mutate(input, {
              onSuccess: (contact) => {
                allowLeaveRef.current = true;
                notify(`${fullName(contact)} was added.`);
                // replace: Back from the new contact shouldn't land on a filled-in "Add" form.
                void navigate(`/contacts/${contact.id}`, { replace: true });
              },
              onError: form.showSubmitError,
            })
          }
        />
      </div>
    </>
  );
}
