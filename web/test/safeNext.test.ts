import { describe, expect, it } from 'vitest';
import { safeNextPath } from '../src/auth/safeNext';

describe('safeNextPath (post-login redirect)', () => {
  it.each([
    ['/contacts?q=smith&page=2', '/contacts?q=smith&page=2'],
    ['/contacts/abc/edit', '/contacts/abc/edit'],
  ])('keeps same-site path %s', (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it.each([null, '', 'https://evil.example', '//evil.example/path', '/\\evil.example', 'contacts'])(
    'falls back to /contacts for %j (no open redirect)',
    (input) => {
      expect(safeNextPath(input)).toBe('/contacts');
    },
  );
});
