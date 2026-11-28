import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fp from 'fastify-plugin';
import fastifyStatic from '@fastify/static';
import { API_PREFIX } from '@contacts/shared';

/**
 * Serves the built single-page app from the API process, so the browser sees ONE origin:
 *  - the SameSite=Strict session cookie just works, with no CORS anywhere
 *  - one container, one health check, one thing to deploy
 *
 * Caching: Vite puts a content hash in every asset filename (`/assets/index-8sdEAvtz.js`), so
 * assets can be cached for a year as immutable. index.html is never cached, so a deploy is
 * picked up on the next page load.
 *
 * Client-side routes (`/contacts/123/edit`) aren't files. Any GET for a non-API path that
 * accepts HTML gets index.html, and the router takes it from there. Unknown /api paths still get
 * the JSON 404 envelope.
 */
export const staticPlugin = fp<{ root: string }>(
  async (app, { root }) => {
    const dir = resolve(root);
    if (!existsSync(join(dir, 'index.html'))) {
      throw new Error(`STATIC_DIR=${root} has no index.html (did the web build run?)`);
    }

    await app.register(fastifyStatic, {
      root: dir,
      prefix: '/',
      index: false,
      // Requests for missing files fall through to the not-found handler (the SPA fallback below).
      wildcard: true,
      setHeaders(res, path) {
        res.header(
          'cache-control',
          path.includes(`${join('assets', '')}`)
            ? 'public, max-age=31536000, immutable'
            : 'no-cache',
        );
      },
    });

    app.get('/', { schema: { hide: true } }, (_req, reply) =>
      reply.header('cache-control', 'no-cache').sendFile('index.html'),
    );
  },
  { name: 'static' },
);

/** True if this request should get the SPA's index.html rather than a JSON 404. */
export function wantsSpaShell(method: string, url: string, accept: string | undefined): boolean {
  return (
    (method === 'GET' || method === 'HEAD') &&
    !url.startsWith(`${API_PREFIX}/`) &&
    url !== API_PREFIX &&
    (accept ?? '').includes('text/html')
  );
}
