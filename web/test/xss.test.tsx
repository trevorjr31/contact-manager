import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetFakeApi } from './fakeApi';
import { renderApp } from './render';

/**
 * Stored XSS: contact data containing HTML or script must always render as text. React escapes
 * by default; these tests fail if anyone adds a raw-HTML path (dangerouslySetInnerHTML, a
 * Markdown renderer, a hand-built href, …) that lets the data become markup.
 */
const XSS = {
  firstName: '<img src=x onerror=alert(1)>',
  lastName: '<script>alert(2)</script>',
  email: '"><svg/onload=alert(3)>@xss.test',
  tags: ['<b onclick=alert(4)>x</b>', 'javascript:alert(5)'],
};
const FULL_NAME = `${XSS.firstName} ${XSS.lastName}`;

/** Elements the payloads would create if they were interpreted as HTML. */
function injectedElements(): Element[] {
  const main = document.querySelector('main');
  if (!main) throw new Error('no <main>');
  return [...main.querySelectorAll('img, script, svg, b, iframe, object, embed')];
}

beforeEach(() => {
  resetFakeApi();
  vi.spyOn(window, 'alert').mockImplementation(() => {});
});

describe('stored XSS payloads render as text', () => {
  it('on the detail page: heading, email link, tags and page title', async () => {
    const c = db.add(XSS);
    renderApp(`/contacts/${c.id}`);

    expect(await screen.findByRole('heading', { name: FULL_NAME })).toBeInTheDocument();
    expect(injectedElements()).toEqual([]);
    expect(window.alert).not.toHaveBeenCalled();

    // Shown exactly as typed.
    expect(screen.getByText(XSS.tags[0]!)).toBeInTheDocument();
    expect(screen.getByText(XSS.tags[1]!)).toBeInTheDocument();
    expect(document.title).toContain(FULL_NAME);

    // Links built from data keep their fixed, harmless scheme.
    const mail = screen.getByRole('link', { name: XSS.email });
    expect(mail.getAttribute('href')).toBe(`mailto:${XSS.email}`);
    expect(mail.getAttribute('href')).not.toMatch(/^javascript:/i);
  });

  it('in the contact list and search results', async () => {
    db.add(XSS);
    renderApp('/contacts');
    expect(await screen.findByRole('link', { name: FULL_NAME })).toBeInTheDocument();
    expect(injectedElements()).toEqual([]);
    expect(window.alert).not.toHaveBeenCalled();
  });

  it('as plain values in the edit form', async () => {
    const c = db.add(XSS);
    renderApp(`/contacts/${c.id}/edit`);
    expect(await screen.findByRole('textbox', { name: /^First name/ })).toHaveValue(XSS.firstName);
    expect(screen.getByRole('textbox', { name: /^Last name/ })).toHaveValue(XSS.lastName);
    expect(screen.getByRole('textbox', { name: /^Tags/ })).toHaveValue(XSS.tags.join(', '));
    expect(injectedElements()).toEqual([]);
  });

  it('in a search term shown back in the empty state', async () => {
    renderApp(`/contacts?q=${encodeURIComponent('<img src=x onerror=alert(6)>')}`);
    expect(
      await screen.findByRole('heading', {
        name: 'No contacts match “<img src=x onerror=alert(6)>”',
      }),
    ).toBeInTheDocument();
    expect(injectedElements()).toEqual([]);
    expect(window.alert).not.toHaveBeenCalled();
  });
});
