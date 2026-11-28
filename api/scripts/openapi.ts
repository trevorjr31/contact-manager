/**
 * `npm run openapi` writes api/openapi.json from the route schemas.
 * `npm run openapi -- --check` exits 1 if the committed file is out of date (for CI).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { generateOpenApiJson, OPENAPI_FILE } from './openapi-spec.js';

const spec = await generateOpenApiJson();

if (process.argv.includes('--check')) {
  const committed = await readFile(OPENAPI_FILE, 'utf8').catch(() => '');
  if (committed !== spec) {
    console.error('api/openapi.json is out of date. Run `npm run openapi` and commit the result.');
    process.exit(1);
  }
  console.log('api/openapi.json is up to date');
} else {
  await writeFile(OPENAPI_FILE, spec);
  console.log(`wrote ${OPENAPI_FILE}`);
}
