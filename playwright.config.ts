import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run the real stack (API + MongoDB + Vite) in the browser. They use their own
 * ports and database (`contacts_e2e`), so they never touch the dev servers or dev data.
 * MongoDB must be running (`npm run db:up`).
 */
const API_PORT = 3100;
const WEB_PORT = 5174;
const MONGO_URL = process.env.E2E_MONGO_URL ?? 'mongodb://localhost:27017/contacts_e2e';

/** Test-only login, created by the seed step below. It exists only in the e2e database. */
export const E2E_USER = { email: 'e2e@example.com', password: 'e2e-test-password-123' };

const apiEnv = {
  NODE_ENV: 'test',
  PORT: String(API_PORT),
  MONGO_URL,
  LOG_LEVEL: 'warn',
  LOGIN_RATE_LIMIT_PER_MINUTE: '1000',
  SEED_USER_EMAIL: E2E_USER.email,
  SEED_USER_PASSWORD: E2E_USER.password,
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false, // the tests share one database
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // Fresh, migrated, seeded database on every run. Fixed seed, so the data is the same each time.
      command:
        'npm run build -w @contacts/shared && npm run migrate -w @contacts/api && npm run seed -w @contacts/api -- --count 60 --seed 7 --reset && npx tsx api/src/server.ts',
      url: `http://localhost:${API_PORT}/api/health/ready`,
      env: apiEnv,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      // The production build (served by `vite preview`, which keeps the /api proxy), so the tests
      // cover the real bundle rather than the dev server.
      command: `npm run build -w @contacts/web && npm exec -w @contacts/web -- vite preview --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      env: { API_URL: `http://localhost:${API_PORT}` },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
