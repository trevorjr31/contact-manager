import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

/**
 * Stored XSS in a real browser: a contact whose fields contain HTML and script is saved through
 * the real API, then shown on every page that displays it. Nothing may execute (no dialog ever
 * opens) and nothing may become markup (no injected elements).
 */
test('stored XSS payloads never execute or become markup', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', async (d) => {
    dialogs.push(d.message());
    await d.dismiss();
  });

  await signIn(page);
  const payload = {
    firstName: '<img src=x onerror=alert(1)>',
    lastName: '<script>alert(2)</script>',
    email: `"><svg/onload=alert(3)>.${Date.now()}@xss.test`,
    tags: ['<b onclick=alert(4)>x</b>', 'javascript:alert(5)'],
  };
  // page.request shares the signed-in browser context's cookies.
  const created = await page.request.post('/api/contacts', { data: payload });
  expect(created.status()).toBe(201);
  const { id, version } = (await created.json()) as { id: string; version: number };
  const fullName = `${payload.firstName} ${payload.lastName}`;

  const injected = () =>
    page.locator('main').locator('img, script, svg, b, iframe, object, embed').count();

  try {
    // Detail page
    await page.goto(`/contacts/${id}`);
    await expect(page.getByRole('heading', { name: fullName })).toBeVisible();
    await expect(page.getByText(payload.tags[0]!)).toBeVisible();
    expect(await page.getByRole('link', { name: payload.email }).getAttribute('href')).toBe(
      `mailto:${payload.email}`,
    );
    expect(await injected()).toBe(0);

    // List / search
    await page.goto(`/contacts?q=${encodeURIComponent('<img')}`);
    await expect(page.getByRole('link', { name: fullName })).toBeVisible();
    expect(await injected()).toBe(0);

    // Edit form
    await page.goto(`/contacts/${id}/edit`);
    await expect(page.getByLabel(/^First name/)).toHaveValue(payload.firstName);
    expect(await injected()).toBe(0);

    // Give any (wrongly) injected handler a moment to fire before checking.
    await page.waitForTimeout(500);
    expect(dialogs, 'no script may run').toEqual([]);
  } finally {
    await page.request.delete(`/api/contacts/${id}`, { headers: { 'if-match': `"${version}"` } });
  }
});
