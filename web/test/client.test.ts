import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { apiRequest, ApiError } from '../src/api/client';
import { apiError, calls, resetFakeApi, server } from './fakeApi';

beforeEach(resetFakeApi);

describe('apiRequest', () => {
  it('returns parsed JSON, and undefined for 204', async () => {
    server.use(
      http.get('*/api/thing', () => HttpResponse.json({ ok: true })),
      http.delete('*/api/thing', () => new HttpResponse(null, { status: 204 })),
    );
    expect(await apiRequest('/thing')).toEqual({ ok: true });
    expect(await apiRequest('/thing', { method: 'DELETE' })).toBeUndefined();
  });

  it('sends JSON bodies and If-Match as a quoted ETag', async () => {
    server.use(http.put('*/api/thing', () => HttpResponse.json({})));
    await apiRequest('/thing', { method: 'PUT', body: { a: 1 }, ifMatchVersion: 3 });
    expect(calls.at(-1)).toMatchObject({ method: 'PUT', ifMatch: '"3"', body: { a: 1 } });
  });

  it('turns the API error envelope into an ApiError with field errors', async () => {
    server.use(
      http.post('*/api/thing', () =>
        apiError(422, 'VALIDATION_FAILED', 'Some fields are invalid', {
          details: [
            { field: 'email', message: 'must be a valid email address' },
            { field: 'tags.1', message: 'must be at least 1 characters' },
          ],
        }),
      ),
    );
    const err = await apiRequest('/thing', { method: 'POST', body: {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Some fields are invalid',
      correlationId: 'test-validation_failed',
    });
    expect((err as ApiError).fieldErrors()).toEqual({
      email: 'must be a valid email address',
      tags: 'must be at least 1 characters',
    });
  });

  it('explains a gateway error with no API body (API down behind the proxy)', async () => {
    server.use(http.get('*/api/thing', () => new HttpResponse('Bad Gateway', { status: 502 })));
    await expect(apiRequest('/thing')).rejects.toMatchObject({
      status: 502,
      code: 'SERVER_UNAVAILABLE',
      message: "The server isn't available right now. Please try again in a moment.",
    });
  });

  it('reports network failures as status 0', async () => {
    server.use(http.get('*/api/thing', () => HttpResponse.error()));
    await expect(apiRequest('/thing')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });
});
