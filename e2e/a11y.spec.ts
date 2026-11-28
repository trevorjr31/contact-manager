import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers';

/** Fails on WCAG 2.1 A/AA violations of serious or critical impact. */
async function expectNoSeriousViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(
    serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length} element(s))`),
    'axe violations',
  ).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`accessibility (${scheme} theme)`, () => {
    test.use({ colorScheme: scheme });

    test('sign-in page', async ({ page }) => {
      await page.goto('/login');
      await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('contact list', async ({ page }) => {
      await signIn(page);
      await expect(page.getByRole('table')).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('form with validation errors', async ({ page }) => {
      await signIn(page, '/contacts/new');
      await page.getByRole('button', { name: 'Add contact' }).click();
      await expect(page.getByText('There are 3 problems')).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('detail page with the delete dialog open', async ({ page }) => {
      await signIn(page);
      await page.getByRole('table').getByRole('link').first().click();
      await page.getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoSeriousViolations(page);
    });
  });
}

test('works at phone width without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page);
  await expect(page.getByRole('table')).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
});
