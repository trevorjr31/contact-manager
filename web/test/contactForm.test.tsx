import { screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { calls, db, resetFakeApi, server } from './fakeApi';
import { renderApp } from './render';

beforeEach(resetFakeApi);

const posts = () => calls.filter((c) => c.method === 'POST' && c.path === '/api/contacts');
const puts = () => calls.filter((c) => c.method === 'PUT');

async function fill(user: ReturnType<typeof renderApp>['user'], values: Record<string, string>) {
  for (const [label, value] of Object.entries(values)) {
    const input = screen.getByRole('textbox', { name: new RegExp(`^${label}`) });
    await user.clear(input);
    if (value) await user.type(input, value);
  }
}

describe('create contact', () => {
  it('validates on submit: focused error summary, field errors, no request', async () => {
    const { user } = renderApp('/contacts/new');
    await user.click(await screen.findByRole('button', { name: 'Add contact' }));

    const summary = await screen.findByRole('alert');
    expect(summary).toHaveTextContent('There are 3 problems');
    expect(summary).toHaveFocus();
    expect(
      within(summary).getByRole('link', { name: 'First name must be at least 2 characters' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^First name/ })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(posts()).toHaveLength(0);

    // Errors update live once shown, and clear when fixed.
    await user.type(screen.getByRole('textbox', { name: /^First name/ }), 'Ada');
    expect(screen.getByRole('textbox', { name: /^First name/ })).not.toHaveAttribute(
      'aria-invalid',
    );
  });

  it('creates the contact, then shows it with a confirmation', async () => {
    const { user, location } = renderApp('/contacts/new');
    await screen.findByRole('heading', { name: 'Add contact' });
    await fill(user, {
      'First name': 'Ada',
      'Last name': 'Lovelace',
      Email: 'ada@example.com',
      Phone: '+44 20 7946 0958',
      Tags: 'math, vip',
    });
    await user.click(screen.getByRole('button', { name: 'Add contact' }));

    expect(await screen.findByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument();
    expect(location()).toMatch(/^\/contacts\/[0-9a-f-]+$/);
    expect(screen.getByText('Ada Lovelace was added.')).toBeInTheDocument();
    expect(posts()[0]?.body).toEqual({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
      phone: '+442079460958',
      tags: ['math', 'vip'],
    });
  });

  it("shows the server's duplicate-email 409 on the email field", async () => {
    db.add({ firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' });
    const { user } = renderApp('/contacts/new');
    await screen.findByRole('heading', { name: 'Add contact' });
    await fill(user, { 'First name': 'Ada', 'Last name': 'Byron', Email: 'ADA@example.com' });
    await user.click(screen.getByRole('button', { name: 'Add contact' }));

    expect(await screen.findByText('There is a problem')).toBeInTheDocument();
    expect(screen.getAllByText('Email is already used by another contact')).toHaveLength(2); // field + summary
    expect(screen.getByRole('textbox', { name: /^Email/ })).toHaveAttribute('aria-invalid', 'true');
  });

  it('sends only one request when Save is clicked repeatedly', async () => {
    server.use(
      http.post('*/api/contacts', async ({ request }) => {
        await delay(150);
        const body = (await request.json()) as { firstName: string; lastName: string };
        const c = db.add(body);
        return HttpResponse.json(c, { status: 201 });
      }),
    );
    const { user } = renderApp('/contacts/new');
    await screen.findByRole('heading', { name: 'Add contact' });
    await fill(user, { 'First name': 'Ada', 'Last name': 'Lovelace', Email: 'ada@example.com' });

    const button = screen.getByRole('button', { name: 'Add contact' });
    await user.click(button);
    await user.click(button);
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();

    await screen.findByRole('heading', { name: 'Ada Lovelace' });
    expect(posts()).toHaveLength(1);
  });

  it('asks before leaving with unsaved changes', async () => {
    const { user, location } = renderApp('/contacts/new');
    await screen.findByRole('heading', { name: 'Add contact' });
    await fill(user, { 'First name': 'Ada' });

    await user.click(screen.getByRole('link', { name: 'All contacts' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discard unsaved changes?' });
    expect(within(dialog).getByRole('button', { name: 'Keep editing' })).toHaveFocus();

    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(location()).toBe('/contacts/new');
    expect(screen.getByRole('textbox', { name: /^First name/ })).toHaveValue('Ada');

    await user.click(screen.getByRole('link', { name: 'All contacts' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard changes' }),
    );
    await waitFor(() => expect(location()).toBe('/contacts'));
  });
});

describe('edit contact', () => {
  it('saves with If-Match and shows the result', async () => {
    const ada = db.add({ firstName: 'Ada', lastName: 'Lovelace' });
    const { user } = renderApp(`/contacts/${ada.id}/edit`);
    await screen.findByRole('heading', { name: 'Edit contact' });
    await fill(user, { 'Last name': 'Byron' });
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('heading', { name: 'Ada Byron' })).toBeInTheDocument();
    expect(puts()[0]).toMatchObject({ ifMatch: '"1"' });
  });

  it('resolves a conflict: shows their changes, keeps mine, and can overwrite', async () => {
    const ada = db.add({ firstName: 'Ada', lastName: 'Lovelace', tags: ['math'] });
    const { user } = renderApp(`/contacts/${ada.id}/edit`);
    await screen.findByRole('heading', { name: 'Edit contact' });
    await fill(user, { 'First name': 'Augusta' });

    // Meanwhile, someone else saves a change.
    db.contacts.set(ada.id, { ...ada, lastName: 'King', tags: ['math', 'vip'], version: 2 });

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    const panel = await screen.findByRole('alert');
    expect(panel).toHaveTextContent('Someone else changed this contact');
    expect(panel).toHaveTextContent('Last name: King');
    expect(panel).toHaveTextContent('Tags: math, vip');
    expect(panel).not.toHaveTextContent('First name');
    expect(screen.getByRole('textbox', { name: /^First name/ })).toHaveValue('Augusta'); // my edit is kept

    await user.click(within(panel).getByRole('button', { name: 'Overwrite with mine' }));
    expect(await screen.findByRole('heading', { name: 'Augusta Lovelace' })).toBeInTheDocument();
    expect(puts().map((p) => p.ifMatch)).toEqual(['"1"', '"2"']);
  });

  it('resolves a conflict by taking their version', async () => {
    const ada = db.add({ firstName: 'Ada', lastName: 'Lovelace' });
    const { user } = renderApp(`/contacts/${ada.id}/edit`);
    await screen.findByRole('heading', { name: 'Edit contact' });
    await fill(user, { 'First name': 'Augusta' });
    db.contacts.set(ada.id, { ...ada, lastName: 'King', version: 2 });

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await user.click(
      within(await screen.findByRole('alert')).getByRole('button', {
        name: 'Discard mine, use theirs',
      }),
    );

    expect(screen.getByRole('textbox', { name: /^First name/ })).toHaveValue('Ada');
    expect(screen.getByRole('textbox', { name: /^Last name/ })).toHaveValue('King');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('explains when the contact was deleted while editing, and disables the form', async () => {
    const ada = db.add({ firstName: 'Ada', lastName: 'Lovelace' });
    const { user } = renderApp(`/contacts/${ada.id}/edit`);
    await screen.findByRole('heading', { name: 'Edit contact' });
    db.contacts.delete(ada.id);

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByRole('heading', { name: 'This contact has been deleted' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('shows "not found" for an unknown contact', async () => {
    renderApp('/contacts/00000000-0000-4000-8000-999999999999/edit');
    expect(await screen.findByRole('heading', { name: 'Contact not found' })).toBeInTheDocument();
  });
});
