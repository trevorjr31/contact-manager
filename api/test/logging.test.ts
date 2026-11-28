import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { AccessLogController, LOG_REDACT_PATHS } from '../src/http/logging.js';

/** Calls requestCompleted with minimal fake request/reply objects; returns [level, entry] pairs. */
function complete(opts: { url: string; route: string; status: number; userId?: string }) {
  const out: [string, Record<string, unknown>][] = [];
  new AccessLogController().requestCompleted(
    null,
    {
      method: 'GET',
      url: opts.url,
      routeOptions: { url: opts.route },
      user: opts.userId ? { sub: opts.userId } : null,
    } as never,
    {
      statusCode: opts.status,
      elapsedTime: 12.7,
      log: {
        info: (o: Record<string, unknown>) => out.push(['info', o]),
        error: (o: Record<string, unknown>) => out.push(['error', o]),
      },
    } as never,
  );
  return out;
}

describe('logging', () => {
  it('redacts secrets anywhere in a log object', () => {
    const out: string[] = [];
    const log = pino(
      { redact: { paths: LOG_REDACT_PATHS, censor: '[redacted]' } },
      new Writable({
        write(chunk, _enc, cb) {
          out.push(String(chunk));
          cb();
        },
      }),
    );
    log.info({
      req: { headers: { cookie: 'session=abc', authorization: 'Bearer x' } },
      body: { password: 'hunter2' },
      user: { passwordHash: 'scrypt$secret' },
    });
    expect(out.join('')).not.toMatch(/session=abc|Bearer x|hunter2|scrypt\$secret/);
    expect(out.join('')).toContain('[redacted]');
  });

  it('access log: one structured line, with no query string (search terms are personal data)', () => {
    const lines = complete({
      url: '/api/contacts?q=secret-search-term',
      route: '/api/contacts',
      status: 200,
      userId: 'user-1',
    });
    expect(lines).toEqual([
      [
        'info',
        {
          method: 'GET',
          route: '/api/contacts',
          path: '/api/contacts',
          statusCode: 200,
          responseTime: 13,
          userId: 'user-1',
        },
      ],
    ]);
    expect(JSON.stringify(lines)).not.toContain('secret-search-term');
  });

  it('logs 5xx at error and everything else (including expected 4xx) at info', () => {
    const level = (status: number) => complete({ url: '/api/x', route: '/api/x', status })[0]?.[0];
    expect([200, 401, 422, 500, 503].map(level)).toEqual([
      'info',
      'info',
      'info',
      'error',
      'error',
    ]);
  });

  it('skips health probes', () => {
    const c = new AccessLogController();
    expect(c.isLogDisabled({ url: '/api/health' } as never)).toBe(true);
    expect(c.isLogDisabled({ url: '/api/health/ready' } as never)).toBe(true);
    expect(c.isLogDisabled({ url: '/api/contacts' } as never)).toBe(false);
  });
});

describe('Cloud Logging format (non-development)', () => {
  it('writes severity, message and an ISO timestamp', async () => {
    const { loggerOptions } = await import('../src/http/logging.js');
    const lines: Record<string, unknown>[] = [];
    const log = pino(
      loggerOptions({ nodeEnv: 'production', logLevel: 'info' }),
      new Writable({
        write(chunk, _enc, cb) {
          lines.push(JSON.parse(String(chunk)) as Record<string, unknown>);
          cb();
        },
      }),
    );
    log.info({ route: '/api/contacts' }, 'request completed');
    log.warn('slow');
    log.error({ password: 'hunter2' }, 'boom');
    expect(lines.map((l) => [l.severity, l.message])).toEqual([
      ['INFO', 'request completed'],
      ['WARNING', 'slow'],
      ['ERROR', 'boom'],
    ]);
    expect(lines[0]).toMatchObject({ route: '/api/contacts', level: 30 });
    expect(String(lines[0]?.time)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(JSON.stringify(lines)).not.toContain('hunter2');
  });
});
