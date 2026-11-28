import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, resetFakeApi } from './fakeApi';
import { renderApp } from './render';

beforeEach(resetFakeApi);

describe('authentication flow', () => {
  it('sends a signed-out user to /login and back to the exact page after signing in', async () => {
    db.signedIn = false;
    db.add({ firstName: 'Ada', lastName: 'Lovelace' });
    const { user, location } = renderApp('/contacts?q=ada');

    await screen.findByRole('heading', { name: 'Sign in' });
    expect(location()).toBe('/login?next=%2Fcontacts%3Fq%3Dada');
    expect(screen.getByText('Please sign in to continue.')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Email/), 'demo@example.com');
    await user.type(screen.getByLabelText(/Password/), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect');

    await user.clear(screen.getByLabelText(/Password/));
    await user.type(screen.getByLabelText(/Password/), 'right-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await screen.findByRole('link', { name: 'Ada Lovelace' });
    expect(location()).toBe('/contacts?q=ada');
    expect(screen.getByRole('searchbox')).toHaveValue('ada');
  });

  it('asks for missing fields without calling the API', async () => {
    db.signedIn = false;
    const { user } = renderApp('/login');
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter your email')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
  });

  it('ignores an unsafe ?next= and goes to the contacts list instead', async () => {
    db.signedIn = false;
    const { user, location } = renderApp('/login?next=//evil.example');
    await user.type(await screen.findByLabelText(/Email/), 'demo@example.com');
    await user.type(screen.getByLabelText(/Password/), 'right-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { name: 'Contacts' });
    expect(location()).toBe('/contacts');
  });

  it('redirects to sign-in when the session expires mid-use, remembering the page', async () => {
    const ada = db.add({ firstName: 'Ada', lastName: 'Lovelace' });
    const { user, location } = renderApp('/contacts');
    const link = await screen.findByRole('link', { name: 'Ada Lovelace' });

    db.signedIn = false; // the server-side session ends
    await user.click(link);

    await screen.findByRole('heading', { name: 'Sign in' });
    expect(location()).toBe(`/login?next=${encodeURIComponent(`/contacts/${ada.id}`)}`);
  });

  it('signs out from the header', async () => {
    const { user, location } = renderApp('/contacts');
    const nav = await screen.findByRole('navigation', { name: 'Account' });
    expect(within(nav).getByText('Demo User')).toBeInTheDocument();
    await user.click(within(nav).getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(location()).toBe('/login');
    expect(await screen.findByText('You have signed out.')).toBeInTheDocument();
  });
});
