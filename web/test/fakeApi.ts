/**
 * An in-memory stand-in for the REST API, built on MSW. It follows the real contract (error
 * envelope, ETag/If-Match, 401/404/409/412/428), so UI tests exercise the same responses the
 * real API gives. Tests set up data with `db`, and override single endpoints with `server.use(...)`
 * to force specific failures.
 */
import { http, HttpResponse, type JsonBodyType } from 'msw';
import { setupServer } from 'msw/node';
import type { Contact, ContactInput, Session } from '@contacts/shared';

export const DEMO_SESSION: Session = {
  user: {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'demo@example.com',
    name: 'Demo User',
  },
  expiresAt: '2030-01-01T00:00:00.000Z',
};

let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

export const db = {
  signedIn: true,
  contacts: new Map<string, Contact>(),
  reset() {
    this.signedIn = true;
    this.contacts.clear();
    seq = 0;
  },
  add(
    input: Partial<ContactInput> & { firstName: string; lastName: string },
    extra: Partial<Contact> = {},
  ): Contact {
    const now = '2026-11-01T10:00:00.000Z';
    const c: Contact = {
      id: uuid(),
      email: `${input.firstName.toLowerCase()}@example.com`,
      tags: [],
      version: 1,
      createdAt: now,
      updatedAt: now,
      ...input,
      ...extra,
    } as Contact;
    this.contacts.set(c.id, c);
    return c;
  },
};

/** Every call the UI makes, recorded so tests can assert on requests (e.g. "only one POST"). */
export const calls: { method: string; path: string; ifMatch: string | null; body: unknown }[] = [];

export function apiError(status: number, code: string, message: string, extra: object = {}) {
  return HttpResponse.json(
    { code, message, correlationId: `test-${code.toLowerCase()}`, ...extra } as JsonBodyType,
    { status },
  );
}

const unauthenticated = () => apiError(401, 'UNAUTHENTICATED', 'Please sign in to continue.');
const etag = (c: Contact) => ({ etag: `"${c.version}"` });

const handlers = [
  http.get('*/api/auth/me', () =>
    db.signedIn ? HttpResponse.json(DEMO_SESSION) : unauthenticated(),
  ),

  http.post('*/api/auth/login', async ({ request }) => {
    const body = (await request.json()) as { email: string; password: string };
    if (body.password !== 'right-password') {
      return apiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
    }
    db.signedIn = true;
    return HttpResponse.json(DEMO_SESSION);
  }),

  http.post('*/api/auth/logout', () => {
    db.signedIn = false;
    return new HttpResponse(null, { status: 204 });
  }),

  http.get('*/api/contacts', ({ request }) => {
    if (!db.signedIn) return unauthenticated();
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const page = Number(url.searchParams.get('page') ?? 1);
    const pageSize = Number(url.searchParams.get('pageSize') ?? 20);
    const all = [...db.contacts.values()]
      .filter(
        (c) => !q || [c.firstName, c.lastName, c.email].some((f) => f.toLowerCase().startsWith(q)),
      )
      .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.id.localeCompare(b.id));
    return HttpResponse.json({
      items: all.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total: all.length,
      totalPages: Math.ceil(all.length / pageSize),
    });
  }),

  http.get('*/api/contacts/:id', ({ params }) => {
    if (!db.signedIn) return unauthenticated();
    const c = db.contacts.get(String(params.id));
    return c
      ? HttpResponse.json(c, { headers: etag(c) })
      : apiError(404, 'NOT_FOUND', 'Contact not found');
  }),

  http.post('*/api/contacts', async ({ request }) => {
    if (!db.signedIn) return unauthenticated();
    const input = (await request.json()) as ContactInput;
    if (
      [...db.contacts.values()].some((c) => c.email.toLowerCase() === input.email.toLowerCase())
    ) {
      return apiError(409, 'DUPLICATE_EMAIL', 'A contact with this email already exists', {
        details: [{ field: 'email', message: 'is already used by another contact' }],
      });
    }
    const c = db.add(input);
    return HttpResponse.json(c, { status: 201, headers: etag(c) });
  }),

  http.put('*/api/contacts/:id', async ({ request, params }) => {
    if (!db.signedIn) return unauthenticated();
    const c = db.contacts.get(String(params.id));
    if (!c) return apiError(404, 'NOT_FOUND', 'Contact not found');
    const ifMatch = request.headers.get('if-match');
    if (!ifMatch) return apiError(428, 'PRECONDITION_REQUIRED', 'If-Match required');
    if (ifMatch !== `"${c.version}"`) {
      return apiError(412, 'VERSION_CONFLICT', 'This contact was changed by someone else.', {
        details: { currentVersion: c.version },
      });
    }
    const input = (await request.json()) as ContactInput;
    const { phone, ...rest } = c; // PUT replaces: an omitted phone is cleared
    const updated: Contact = {
      ...rest,
      ...input,
      tags: input.tags ?? [],
      version: c.version + 1,
      updatedAt: '2026-11-02T10:00:00.000Z',
    };
    db.contacts.set(c.id, updated);
    return HttpResponse.json(updated, { headers: etag(updated) });
  }),

  http.delete('*/api/contacts/:id', ({ request, params }) => {
    if (!db.signedIn) return unauthenticated();
    const c = db.contacts.get(String(params.id));
    if (!c) return apiError(404, 'NOT_FOUND', 'Contact not found');
    const ifMatch = request.headers.get('if-match');
    if (ifMatch && ifMatch !== `"${c.version}"`) {
      return apiError(412, 'VERSION_CONFLICT', 'Changed by someone else.', {
        details: { currentVersion: c.version },
      });
    }
    db.contacts.delete(c.id);
    return new HttpResponse(null, { status: 204 });
  }),
];

export const server = setupServer(...handlers);

// Record every request, including ones answered by a test's own server.use() override.
server.events.on('request:start', ({ request }) => {
  const url = new URL(request.url);
  const entry: (typeof calls)[number] = {
    method: request.method,
    path: url.pathname + url.search,
    ifMatch: request.headers.get('if-match'),
    body: undefined,
  };
  calls.push(entry);
  void request
    .clone()
    .text()
    .then((text) => {
      entry.body = text ? (JSON.parse(text) as unknown) : undefined;
    })
    .catch(() => {});
});

/** Clears the recorded calls and the in-memory data. Call in beforeEach. */
export function resetFakeApi() {
  calls.length = 0;
  db.reset();
}
