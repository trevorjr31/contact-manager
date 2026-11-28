import { expect, type Page } from '@playwright/test';
import { E2E_USER } from '../playwright.config';

/** Signs in through the real login page. */
export async function signIn(page: Page, next = '/contacts') {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel(/^Email/).fill(E2E_USER.email);
  await page.getByLabel(/^Password/).fill(E2E_USER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** A unique email per test run, so tests don't collide with each other or with earlier runs. */
export const uniqueEmail = (prefix: string) => `${prefix}.${Date.now()}@e2e.test`;
