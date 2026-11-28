/**
 * Local convenience: loads `api/.env` (if present) into process.env, using Node's built-in
 * loader (no dotenv dependency). Variables already set in the environment win.
 *
 * Skipped in production, where configuration comes only from the platform (Cloud Run env vars
 * and Secret Manager), so a stray file baked into an image can never change behaviour.
 * Import this first in every entry point.
 */
if (process.env.NODE_ENV !== 'production') {
  try {
    process.loadEnvFile('.env');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
}
