import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { generateOpenApiJson, OPENAPI_FILE } from '../scripts/openapi-spec.js';

describe('OpenAPI contract', () => {
  it('committed api/openapi.json matches the route schemas (run `npm run openapi` if this fails)', async () => {
    expect(await readFile(OPENAPI_FILE, 'utf8')).toBe(await generateOpenApiJson());
  });

  it('documents every route with tags, security and error responses', async () => {
    const spec = JSON.parse(await generateOpenApiJson());
    expect(spec.openapi).toBe('3.1.0');
    expect(Object.keys(spec.paths).sort()).toEqual([
      '/api/auth/login',
      '/api/auth/logout',
      '/api/auth/me',
      '/api/contacts',
      '/api/contacts/{id}',
      '/api/health',
      '/api/health/ready',
    ]);
    const put = spec.paths['/api/contacts/{id}'].put;
    expect(put.security).toEqual([{ cookieAuth: [] }]);
    expect(put.parameters).toContainEqual(
      expect.objectContaining({ in: 'header', name: 'if-match' }),
    );
    expect(Object.keys(put.responses)).toEqual(
      expect.arrayContaining(['200', '401', '404', '409', '412', '422', '428', '500']),
    );
    expect(put.responses['200'].headers.ETag).toBeDefined();
    expect(spec.paths['/api/contacts'].post.responses['201'].headers.Location).toBeDefined();
    expect(spec.components.securitySchemes.cookieAuth).toEqual({
      type: 'apiKey',
      in: 'cookie',
      name: 'session',
    });
  });
});
