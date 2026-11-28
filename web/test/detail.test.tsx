import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { calls, db, resetFakeApi } from './fakeApi';
import { renderApp } from './render';

beforeEach(resetFakeApi);

const deletes = () => calls.filter((c) => c.method === 'DELETE');

describe('contact detail and delete', () => {
  it('shows the contact', async () => {
    const ada = db.add({
      firstName: 'Ada',
      lastName: 'Lovelace',
      phone: '+441234567890',
      tags: ['math'],
    });
    renderApp(`/contacts/${ada.id}`);
    expect(await screen.findByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ada@example.com' })).toHaveAttribute(
      'href',
      'mailto:ada@example.com',
    );
    expect(screen.getByRole('link', { name: '+441234567890' })).toHaveAttribute(
      'href',
      'tel:+441234567890',
    );
    expect(screen.getByText('math')).toBeInTheDocument();
  });

  it('asks for confirmation; Cancel deletes nothing', async () => {
    const ada = db.add({ firstName: 'Ada', lastName: 'Lovelace' });
    const { user } = renderApp(`/contacts/${ada.id}`);
    await user.click(await screen.findByRole('button', { name: 'Delete' }));

    const dialog = screen.getByRole('dialog', { name: 'Delete Ada Lovelace?' });
    expect(dialog).toHaveTextContent("It can't be undone.");
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(deletes()).toHaveLength(0);
  });

  it('deletes with If-Match and returns to the list the user came from', async () => {
    const ada = db.add({ firstName: 'Ada', lastName: 'Lovelace' });
    db.add({ firstName: 'Grace', lastName: 'Hopper' });
    sessionStorage.setItem('contacts:lastListUrl', '/contacts?q=a');
    const { user, location } = renderApp(`/contacts/${ada.id}`);

    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete contact' }),
    );

    await waitFor(() => expect(location()).toBe('/contacts?q=a'));
    expect(await screen.findByText('Ada Lovelace was deleted.')).toBeInTheDocument();
    expect(deletes()[0]).toMatchObject({ ifMatch: '"1"' });
    expect(db.contacts.has(ada.id)).toBe(false);
  });

  it('does not delete a contact that changed since it was opened', async () => {
    const ada = db.add({ firstName: 'Ada', lastName: 'Lovelace' });
    const { user } = renderApp(`/contacts/${ada.id}`);
    await user.click(await screen.findByRole('button', { name: 'Delete' }));

    db.contacts.set(ada.id, { ...ada, lastName: 'King', version: 2 });
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete contact' }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'changed by someone else after you opened it',
    );
    // The latest version is shown so the user can decide again.
    expect(await screen.findByRole('heading', { name: 'Ada King' })).toBeInTheDocument();
    expect(db.contacts.has(ada.id)).toBe(true);
  });
});
