/**
 * Only same-site paths are allowed as a post-login destination. `//evil.com` and
 * `https://…` would make the login page an open redirect.
 */
export function safeNextPath(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
    return '/contacts';
  }
  return next;
}
