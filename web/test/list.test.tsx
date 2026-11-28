import { screen, waitFor } from '@testing-library/react';
import { http } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { apiError, calls, db, resetFakeApi, server } from './fakeApi';
import { renderApp } from './render';

beforeEach(resetFakeApi);

const listCalls = () =>
  calls.filter((c) => c.method === 'GET' && c.path.startsWith('/api/contacts?'));

describe('contact list', () => {
  it('shows the empty state with a way to add the first contact', async () => {
    renderApp('/contacts');
    expect(await screen.findByRole('heading', { name: 'No contacts yet' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add your first contact' })).toHaveAttribute(
      'href',
      '/contacts/new',
    );
  });

  it('renders rows, and announces the result count', async () => {
    db.add({ firstName: 'Ada', lastName: 'Lovelace', phone: '+441234567890', tags: ['math'] });
    db.add({ firstName: 'Grace', lastName: 'Hopper' });
    renderApp('/contacts');
    expect(await screen.findByRole('link', { name: 'Grace Hopper' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/contacts\//),
    );
    expect(screen.getByRole('link', { name: 'Ada Lovelace' })).toBeInTheDocument();
    expect(screen.getByText('+441234567890')).toBeInTheDocument();
    expect(screen.getByText('math')).toBeInTheDocument();
    expect(screen.getByText('2 contacts found')).toBeInTheDocument();
    expect(screen.getByText('Showing 1–2 of 2')).toBeInTheDocument();
  });

  it('debounces search into the URL, shows a no-match state, and clears it', async () => {
    db.add({ firstName: 'Ada', lastName: 'Lovelace' });
    const { user, location } = renderApp('/contacts');
    await screen.findByRole('link', { name: 'Ada Lovelace' });

    await user.type(screen.getByRole('searchbox'), 'zzz');
    expect(
      await screen.findByRole('heading', { name: 'No contacts match “zzz”' }),
    ).toBeInTheDocument();
    expect(location()).toBe('/contacts?q=zzz');
    // Typing three letters produced one search request, not three.
    expect(listCalls().filter((c) => c.path.includes('q='))).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    await screen.findByRole('link', { name: 'Ada Lovelace' });
    expect(location()).toBe('/contacts');
  });

  it('keeps sort and page in the URL and marks the sorted column', async () => {
    for (let i = 0; i < 25; i++)
      db.add({ firstName: `Person${i}`, lastName: `Last${String(i).padStart(2, '0')}` });
    const { user, location } = renderApp('/contacts');
    await screen.findByText('Showing 1–20 of 25');

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('Showing 21–25 of 25');
    expect(location()).toBe('/contacts?page=2');

    await user.click(screen.getByRole('button', { name: /^Email/ }));
    await waitFor(() => expect(location()).toBe('/contacts?sort=email'));
    expect(screen.getByRole('columnheader', { name: /Email/ })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    expect(screen.getByRole('columnheader', { name: /Name/ })).toHaveAttribute('aria-sort', 'none');
  });

  it('ignores invalid values in a hand-edited URL instead of causing an API error', async () => {
    db.add({ firstName: 'Ada', lastName: 'Lovelace' });
    renderApp('/contacts?page=abc&pageSize=500&sort=password');
    await screen.findByRole('link', { name: 'Ada Lovelace' });
    expect(listCalls()[0]?.path).toBe('/api/contacts?page=1&pageSize=20&sort=lastName&order=asc');
  });

  it('shows an error with a reference and recovers on retry', async () => {
    db.add({ firstName: 'Ada', lastName: 'Lovelace' });
    server.use(
      http.get(
        '*/api/contacts',
        () => apiError(500, 'INTERNAL_ERROR', 'Something went wrong on our side.'),
        { once: true },
      ),
    );
    const { user } = renderApp('/contacts');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Couldn't load contacts");
    expect(alert).toHaveTextContent('Something went wrong on our side.');
    expect(alert).toHaveTextContent('Reference: test-internal_error');

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Ada Lovelace' })).toBeInTheDocument();
  });
});
