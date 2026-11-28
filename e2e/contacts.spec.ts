import { expect, test } from '@playwright/test';
import { signIn, uniqueEmail } from './helpers';

test('full journey: sign in, create, find, edit, delete', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Contacts' })).toBeVisible();

  // Create
  const email = uniqueEmail('zelda');
  await page.getByRole('link', { name: 'Add contact' }).click();
  await page.getByLabel(/^First name/).fill('Zelda');
  await page.getByLabel(/^Last name/).fill('Zuckerman');
  await page.getByLabel(/^Email/).fill(email);
  await page.getByLabel(/^Phone/).fill('+44 20 7946 0958');
  await page.getByLabel(/^Tags/).fill('e2e, vip');
  await page.getByRole('button', { name: 'Add contact' }).click();
  await expect(page.getByRole('heading', { name: 'Zelda Zuckerman' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'was added' })).toBeVisible();
  await expect(page.getByRole('link', { name: '+442079460958' })).toBeVisible();

  // Find it through search, with the state kept in the URL
  await page.getByRole('link', { name: 'Back to contacts' }).click();
  await page.getByRole('searchbox').fill('zuck');
  await expect(page).toHaveURL(/q=zuck/);
  await expect(page.getByRole('link', { name: 'Zelda Zuckerman' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('searchbox')).toHaveValue('zuck');
  await expect(page.getByRole('link', { name: 'Zelda Zuckerman' })).toBeVisible();

  // Edit
  await page.getByRole('link', { name: 'Zelda Zuckerman' }).click();
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel(/^Last name/).fill('Zimmermann');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Zelda Zimmermann' })).toBeVisible();

  // Delete, returning to the search the user came from
  await page.getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete Zelda Zimmermann?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Delete contact' }).click();
  await expect(page).toHaveURL(/\/contacts\?q=zuck$/);
  await expect(page.getByRole('heading', { name: 'No contacts match “zuck”' })).toBeVisible();
});

test('a signed-out deep link returns to the same view after sign-in', async ({ page }) => {
  await page.goto('/contacts?sort=email&page=2');
  await expect(page).toHaveURL(/\/login\?next=/);
  await signIn(page, '/contacts?sort=email&page=2');
  await expect(page).toHaveURL(/\/contacts\?sort=email&page=2$/);
  await expect(page.getByRole('combobox', { name: 'Sort by' })).toHaveValue('email:asc');
  await expect(page.getByText(/^Showing 21–40 of \d+$/)).toBeVisible();
});

test('two people editing the same contact: the second sees a conflict, not a silent overwrite', async ({
  browser,
}) => {
  const alice = await (await browser.newContext()).newPage();
  const bob = await (await browser.newContext()).newPage();
  await signIn(alice);
  await signIn(bob);

  // Alice creates a contact; both open its edit page.
  const email = uniqueEmail('shared');
  await alice.goto('/contacts/new');
  await alice.getByLabel(/^First name/).fill('Shared');
  await alice.getByLabel(/^Last name/).fill('Record');
  await alice.getByLabel(/^Email/).fill(email);
  await alice.getByRole('button', { name: 'Add contact' }).click();
  await expect(alice.getByRole('heading', { name: 'Shared Record' })).toBeVisible();
  const editUrl = `${new URL(alice.url()).pathname}/edit`;
  await alice.goto(editUrl);
  await bob.goto(editUrl);

  // Alice saves first.
  await alice.getByLabel(/^Last name/).fill('Alice-edit');
  await alice.getByRole('button', { name: 'Save changes' }).click();
  await expect(alice.getByRole('heading', { name: 'Shared Alice-edit' })).toBeVisible();

  // Bob saves from the stale version and is shown Alice's change, with his edit kept.
  await bob.getByLabel(/^First name/).fill('Bob-edit');
  await bob.getByRole('button', { name: 'Save changes' }).click();
  const panel = bob.getByRole('alert').filter({ hasText: 'Someone else changed this contact' });
  await expect(panel).toContainText('Last name: Alice-edit');
  await expect(bob.getByLabel(/^First name/)).toHaveValue('Bob-edit');

  await panel.getByRole('button', { name: 'Overwrite with mine' }).click();
  await expect(bob.getByRole('heading', { name: 'Bob-edit Record' })).toBeVisible();
});
