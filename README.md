# Contacts Manager

A small, production-minded contacts manager built as a take-home assessment: a React UI, a Fastify
REST API and MongoDB, all in TypeScript, with optimistic concurrency, cookie-based auth, an
OpenAPI contract, three layers of tests, load tests, and a CI/CD pipeline to Google Cloud.

**Live:** https://contacts.trevorharvey.com · **Docs:** [Deployment](docs/DEPLOYMENT.md) ·
[Load testing](docs/LOAD-TESTING.md) · [OpenAPI spec](api/openapi.json)

## Tech stack

| Layer    | Choice                                          | Why                                                                                                                                                                       |
| -------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Language | TypeScript (strict) everywhere                  | The API, UI and shared contract use one type system, so client and server can't drift apart.                                                                              |
| API      | Fastify 5                                       | Validates and serializes with JSON Schema, which also produces the OpenAPI spec. Fast, and has structured logging (pino) built in.                                        |
| UI       | React 19 + Vite, React Router 7, TanStack Query | React Router's data router (URL state, unsaved-changes guard) and TanStack Query (server-state cache, retries, keep-previous-page). Plain CSS, with no component library. |
| Database | MongoDB 7 (official `mongodb` driver)           | See [Why MongoDB](#why-mongodb).                                                                                                                                          |
| Tooling  | npm workspaces, ESLint, Prettier, Vitest        | Uses only what npm provides, with no extra monorepo tool to learn.                                                                                                        |

## Repository layout

<details>
<summary><strong>Folder structure</strong></summary>

```
.
├── shared/                 # @contacts/shared: TypeBox contract schemas, error codes, issue formatter
├── api/                    # @contacts/api: Fastify server
│   ├── src/
│   │   ├── app.ts          # buildApp(): builds the app without listening (used by tests)
│   │   ├── config.ts       # env-based config, validated at startup
│   │   ├── server.ts       # entry point: refuses to start with pending migrations, graceful shutdown
│   │   ├── migrate.ts      # migration CLI (npm run db:migrate)
│   │   ├── auth/
│   │   │   ├── auth.plugin.ts      # cookie + JWT setup, app.authenticate hook
│   │   │   ├── auth.routes.ts      # login / logout / me
│   │   │   ├── password.ts         # scrypt hashing
│   │   │   └── users.repository.ts
│   │   ├── http/
│   │   │   ├── validation.ts  # Ajv compilers: strict for bodies, coercing for query/params
│   │   │   ├── errors.ts      # error envelope + domain error → HTTP status mapping
│   │   │   ├── http-error.ts  # HttpError, thrown by handlers
│   │   │   ├── etag.ts        # version ⇄ ETag, If-Match parsing
│   │   │   ├── correlation.ts # x-correlation-id generation/propagation
│   │   │   ├── logging.ts     # access-log controller + redaction list
│   │   │   ├── openapi.ts     # OpenAPI generation + Swagger UI
│   │   │   └── schema-docs.ts # OpenAPI-only annotations (error responses, headers)
│   │   ├── health/            # liveness + readiness probes
│   │   ├── db/
│   │   │   ├── mongo.ts    # connect + ping
│   │   │   ├── plugin.ts   # puts the connection on app.mongo, closes it on shutdown
│   │   │   └── migrations/ # runner + numbered, idempotent migrations
│   │   └── contacts/
│   │       ├── contact.model.ts       # storage document, domain type, normalization
│   │       ├── contacts.repository.ts # all contact queries and writes
│   │       ├── contacts.routes.ts     # REST handlers (thin: HTTP ⇄ repository)
│   │       ├── contact.dto.ts         # domain → wire mapping (ISO dates)
│   │       └── errors.ts              # DuplicateEmail / NotFound / VersionConflict
│   ├── openapi.json        # generated contract, committed (npm run openapi)
│   ├── scripts/            # dev-only tooling, not in the production build
│   │   ├── openapi.ts      # write or --check api/openapi.json
│   │   ├── seed.ts         # seed CLI (npm run db:seed)
│   │   └── seed-data.ts    # deterministic fake-contact generator (faker)
│   └── test/               # Vitest integration tests against real MongoDB
├── web/                    # @contacts/web: React SPA (Vite)
│   └── src/
│       ├── api/            # fetch client (ApiError), TanStack Query hooks, global 401 handling
│       ├── auth/           # RequireAuth gate, safe post-login redirect
│       ├── components/     # Layout, Field, ErrorSummary, ConfirmDialog, Pagination, toasts…
│       ├── contacts/       # form model + validation, list URL state, ContactForm
│       ├── pages/          # Login, List, Detail, Create, Edit, NotFound
│       └── styles.css      # tokens, light/dark, responsive table → cards
│   └── test/               # Vitest + Testing Library + MSW fake API
├── e2e/                    # Playwright end-to-end + axe accessibility specs
├── load/                   # k6 load tests (main mix, contention, login) + slow-query report
├── deploy/
│   ├── gcp-setup.sh        # one-time GCP setup (APIs, registry, secrets, IAM, Workload Identity Federation)
│   ├── gcp-mongo-vm.sh     # one-time MongoDB VM setup (VM, backups, Mongo URL secret)
│   ├── mongo/              # production MongoDB for its own VM: compose, config, app-user init, backups
│   └── artifact-registry-cleanup.json # keeps the 10 newest images, deletes the rest after 14 days
├── playwright.config.ts    # e2e stack: API :3100 + built UI :5174 + contacts_e2e database
├── Dockerfile              # multi-stage production image (API serves the built UI)
├── .github/workflows/ci.yml # checks, tests, e2e, Docker smoke test
├── docker-compose.yml      # MongoDB; `dev` profile (API + client containers, live reload); `app` profile (production image)
└── tsconfig.base.json      # shared strict compiler settings
```

`shared` compiles to `shared/dist`, and `api` and `web` import it from there as `@contacts/shared`.
The root `dev`, `build`, `typecheck` and `test` scripts build `shared` first.

</details>

## Getting started

### Prerequisites

- Node.js 20.11 or newer (see `.nvmrc`)
- Docker Desktop, for the local MongoDB (`npm run db:up`). If `docker` isn't found, add
  `~/.docker/bin` to your `PATH`. Any MongoDB 7 reachable through `MONGO_URL` also works.

### Run locally

```bash
npm install
cp api/.env.example api/.env   # optional; loaded automatically outside production
npm run db:up                  # start MongoDB in Docker
npm run db:migrate             # create collection + indexes (dev also does this on start)
npm run db:seed -- --reset     # 200 fake contacts + the demo login (see "Authentication")
npm run dev                    # build shared, migrate, then shared (watch) + API :3000 + UI :5173
```

Open http://localhost:5173 and sign in with the demo login from `api/.env.example`
(`SEED_USER_EMAIL` / `SEED_USER_PASSWORD`).

<details>
<summary><strong>Run in Docker</strong></summary>

The same development setup, entirely in containers: MongoDB, the **API** and the **web client**,
each in its own container. Your checkout is mounted into them, so edits reload live.

```bash
docker compose --profile dev up     # or: npm run docker:dev
```

| Container   | What it does                                                                                            | URL                       |
| ----------- | ------------------------------------------------------------------------------------------------------- | ------------------------- |
| `mongo`     | MongoDB 7 (data kept in the `mongo-data` volume)                                                        | `localhost:27017`         |
| `dev-deps`  | Runs `npm ci` into Linux-only `node_modules` volumes, then exits                                        |                           |
| `dev-setup` | Builds `shared`, applies migrations, seeds 200 contacts and the demo login, then exits (idempotent)     |                           |
| `api`       | Fastify with live reload (`tsx watch`), plus a watcher that rebuilds `shared`. Healthcheck on readiness | http://localhost:3000     |
| `web`       | Vite dev server with hot reload. Proxies `/api` to the `api` container, so it's still one origin        | **http://localhost:5173** |

The production image is a separate profile (`--profile app`, on :8080). See
[Production image](docs/DEPLOYMENT.md#production-image).

</details>

<details>
<summary><strong>Scripts (run from the repo root)</strong></summary>

| Script                    | What it does                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| `npm run dev`             | Builds `shared`, runs migrations, then runs all three packages in watch mode               |
| `npm run build`           | Production build of every package                                                          |
| `npm run typecheck`       | `tsc --noEmit` in every package                                                            |
| `npm run lint`            | ESLint across the repo                                                                     |
| `npm run format`          | Prettier write (`format:check` for CI)                                                     |
| `npm test`                | API + web unit/integration tests (API tests need MongoDB, see [Testing](#testing))         |
| `npm run test:e2e`        | Playwright end-to-end and accessibility tests against the real stack                       |
| `npm run db:up / down`    | Start or stop the local MongoDB container                                                  |
| `npm run docker:dev`      | MongoDB + API + client in containers with live reload ([details](#getting-started))        |
| `npm run docker:dev:down` | Stop and remove the dev containers (data volumes are kept)                                 |
| `npm run load:smoke` …    | k6 load and capacity tests against the production image. See [Load testing](#load-testing) |
| `npm run db:migrate`      | Apply pending migrations to `MONGO_URL`                                                    |
| `npm run db:seed`         | Insert fake contacts. See [Seed data](#data-layer)                                         |
| `npm run user:create`     | Create a login, or reset its password (prompts for the password)                           |
| `npm run openapi`         | Regenerate `api/openapi.json` (`-- --check` fails if it's out of date)                     |

</details>

<details>
<summary><strong>Configuration</strong></summary>

| Variable                                 | Default                               | Notes                                                                                                                                                         |
| ---------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                               | `development`                         | `development` \| `test` \| `production`                                                                                                                       |
| `HOST`                                   | `0.0.0.0`                             |                                                                                                                                                               |
| `PORT`                                   | `3000`                                |                                                                                                                                                               |
| `LOG_LEVEL`                              | `info`                                | pino levels, or `silent`                                                                                                                                      |
| `MONGO_URL`                              | `mongodb://localhost:27017/contacts`  | `mongodb://` or `mongodb+srv://`. May hold credentials, so it is never logged                                                                                 |
| `MONGO_DB_NAME`                          | from the `MONGO_URL` path             | Database name. Set it when the URL has no path (common for hosted clusters). The app refuses to start if neither gives one, rather than silently using `test` |
| `MONGO_TEST_URL`                         | `mongodb://localhost:27017`           | Tests only. Each test file creates and drops its own database                                                                                                 |
| `JWT_SECRET`                             | dev-only constant                     | **Required in production**, ≥ 32 chars (`openssl rand -base64 48`)                                                                                            |
| `SESSION_TTL_SECONDS`                    | `3600`                                | Session (JWT + cookie) lifetime, 60s–7d                                                                                                                       |
| `COOKIE_SECURE`                          | `true` in production, else `false`    | `Secure` flag on the session cookie                                                                                                                           |
| `LOGIN_RATE_LIMIT_PER_MINUTE`            | `10`                                  | Login attempts per client IP per minute                                                                                                                       |
| `API_DOCS_ENABLED`                       | `false` in production, else `true`    | Serve Swagger UI at `/api/docs` and the spec at `/api/openapi.json`                                                                                           |
| `STATIC_DIR`                             | unset (Docker image: `/app/web/dist`) | Serve the built UI from the API, on the same origin                                                                                                           |
| `TRUST_PROXY`                            | `false`                               | Set behind a load balancer (e.g. `1`), so client IPs and the login rate limit are correct                                                                     |
| `SEED_USER_EMAIL` / `SEED_USER_PASSWORD` | see `api/.env.example`                | Demo login created by `npm run db:seed`                                                                                                                       |

</details>

## API

Every route is under `/api`. Request and response schemas are defined once, as TypeBox schemas in
[`shared/src/contacts.ts`](shared/src/contacts.ts). The UI reuses the same schemas for
client-side validation.

**OpenAPI 3.1 contract:** [`api/openapi.json`](api/openapi.json). It's generated from those route
schemas and committed. Every route has tags, cookie security, documented headers (`If-Match`,
`ETag`, `Location`, `Set-Cookie`) and a description for each error status. In dev, browse it at
**http://localhost:3000/api/docs** (Swagger UI). Sign in with `POST /api/auth/login` from the UI;
the browser keeps the cookie, so "Try it out" then works on the contacts routes.

| Method | Path                | Auth | Success                                 | Errors                                      |
| ------ | ------------------- | ---- | --------------------------------------- | ------------------------------------------- |
| POST   | `/api/auth/login`   | –    | `200` session, sets cookie              | 400, 401, 415, 422, 429                     |
| POST   | `/api/auth/logout`  | –    | `204`, clears cookie                    |                                             |
| GET    | `/api/auth/me`      | ✔    | `200` session                           | 401                                         |
| GET    | `/api/contacts`     | ✔    | `200` page of contacts                  | 400, 401                                    |
| POST   | `/api/contacts`     | ✔    | `201` contact, `Location`, `ETag`       | 400, 401, 409, 413, 415, 422                |
| GET    | `/api/contacts/:id` | ✔    | `200` contact, `ETag`                   | 400, 401, 404                               |
| PUT    | `/api/contacts/:id` | ✔    | `200` contact, new `ETag`               | 400, 401, 404, 409, 412, 413, 415, 422, 428 |
| DELETE | `/api/contacts/:id` | ✔    | `204`                                   | 400, 401, 404, 412                          |
| GET    | `/api/health`       | –    | `200 { "status": "ok" }` (liveness)     |                                             |
| GET    | `/api/health/ready` | –    | `200` / `503` readiness (pings MongoDB) |                                             |

<details>
<summary><strong>Authentication</strong></summary>

Accounts are provisioned, with no sign-up.

- **Locally:** `npm run db:seed` creates or resets a demo login. Its credentials are in
  [`api/.env.example`](api/.env.example) (`SEED_USER_EMAIL` / `SEED_USER_PASSWORD`).
- **Production:** there's no demo login. The seed script refuses `NODE_ENV=production`, and
  production data was seeded with `--skip-demo-user`. Create
  real accounts with `npm run user:create -- --email you@example.com --name "Your Name"`, pointed
  at the production database through the SSH tunnel.

| Endpoint                | Body / response                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `POST /api/auth/login`  | `{ email, password }`, returns `{ user: { id, email, name }, expiresAt }` and sets the cookie |
| `GET /api/auth/me`      | `{ user, expiresAt }` for the current session. The UI calls this on load                      |
| `POST /api/auth/logout` | Clears the cookie. Always `204`                                                               |

**How a session works**

- **The session is a signed JWT (HS256) in a `session` cookie** with `HttpOnly`,
  `SameSite=Strict`, `Path=/api`, `Max-Age` equal to the session TTL, and `Secure` in production.
  The token is never in a response body, so page JavaScript can't read it, and neither can
  injected XSS code.
- **CSRF protection** comes from two things together:
  - `SameSite=Strict`: browsers never attach the cookie to a request started by another site.
  - JSON only: the API parses only `application/json`. A cross-site HTML form can only send
    `x-www-form-urlencoded`, `multipart` or `text/plain`, and those get 415. JSON can only come
    from same-origin `fetch`.

  A CSRF token would add a third layer, which is worth adding if the API is ever served
  cross-origin.

- **No roles.** Any signed-in user can do everything, so the only auth failure is 401.

**Login hardening**

- **Passwords are hashed with scrypt** from Node's standard library.
- **Rate limited:** `LOGIN_RATE_LIMIT_PER_MINUTE` (default 10) attempts per IP per minute, then
  `429` with `Retry-After`.

</details>

<details>
<summary><strong>Contact</strong></summary>

```json
{
  "id": "1a734dc8-cd6c-419a-a773-2c14ade1cb85",
  "firstName": "Ada",
  "lastName": "Lovelace",
  "email": "ada@example.com",
  "phone": "+441234567890",
  "tags": ["math", "vip"],
  "version": 1,
  "createdAt": "2026-11-27T21:40:12.345Z",
  "updatedAt": "2026-11-27T21:40:12.345Z"
}
```

**Writable fields** (the POST and PUT body). Unknown fields are rejected, including `id`,
`version` and the timestamps:

| Field       | Rules                                                                       |
| ----------- | --------------------------------------------------------------------------- |
| `firstName` | required, 2–50 chars, no leading or trailing whitespace                     |
| `lastName`  | required, 2–50 chars, no leading or trailing whitespace                     |
| `email`     | required, `local@domain.tld`, ≤ 254 chars, unique ignoring case and accents |
| `phone`     | optional, E.164 (`+14155552671`). Omit it to clear                          |
| `tags`      | optional, ≤ 20 unique strings of 1–30 chars. Omit or `[]` for none          |

</details>

<details>
<summary><strong>Listing: <code>GET /api/contacts?q=&page=&pageSize=&sort=&order=</code></strong></summary>

| Param      | Default    | Rules                                                                   |
| ---------- | ---------- | ----------------------------------------------------------------------- |
| `q`        | (none)     | ≤ 100 chars. Each word must prefix-match first name, last name or email |
| `page`     | `1`        | integer ≥ 1. A page past the end returns `200` with `items: []`         |
| `pageSize` | `20`       | integer 1–100                                                           |
| `sort`     | `lastName` | `lastName` \| `firstName` \| `email` \| `createdAt` \| `updatedAt`      |
| `order`    | `asc`      | `asc` \| `desc`                                                         |

The response is `{ items, page, pageSize, total, totalPages }`.

**Invalid parameters are rejected with 400, not silently corrected.** This includes unknown
parameters, so a typo like `pagesize=50` fails visibly. A client asking for `pageSize=500`
learns the limit instead of quietly getting 100 rows.

</details>

### Optimistic concurrency (ETag / If-Match)

- **The ETag is the version.** Every contact response carries `ETag: "<version>"`.
- **`PUT` requires `If-Match`.** It must carry the ETag from the client's last read, and the
  update applies only if that is still the current version.
  - No `If-Match` header: **428** `PRECONDITION_REQUIRED`. Without it, an update could
    overwrite someone else's change unseen (a lost update).
  - Stale ETag: **412** `VERSION_CONFLICT`, with `details.currentVersion` and the current
    `ETag` header, so the client can reload, show what changed, and retry.
- **`DELETE` accepts `If-Match` but doesn't require it.** The UI sends it, so a contact edited
  after the user confirmed deletion isn't removed unseen. Scripts can delete unconditionally.
- **Only a single strong ETag is accepted.** `*`, lists of ETags and weak `W/` tags get a 400
  rather than a confusing mismatch.

_Why 412 and not 409:_ RFC 9110 defines 412 as the response to a failed `If-Match`. 409 is used
for the other kind of conflict, a duplicate email, so a client can tell the two apart from the
status code alone.

<details>
<summary><strong>Errors</strong></summary>

Every non-2xx response has the same body:

```json
{
  "code": "VALIDATION_FAILED",
  "message": "Some fields are invalid",
  "details": [
    { "field": "email", "message": "must be a valid email address" },
    { "field": "phone", "message": "must be in E.164 format, e.g. +14155552671" }
  ],
  "correlationId": "c501f2ba-161f-460e-994e-ed25f2c5c0cf"
}
```

| Status | `code`                   | When                                                                      |
| ------ | ------------------------ | ------------------------------------------------------------------------- |
| 400    | `INVALID_REQUEST`        | Malformed JSON, or a bad query parameter, path id or `If-Match` header    |
| 401    | `UNAUTHENTICATED`        | No session cookie, or an invalid or expired one                           |
| 401    | `INVALID_CREDENTIALS`    | Login with a wrong email or password (deliberately doesn't say which)     |
| 404    | `NOT_FOUND`              | Unknown contact or route                                                  |
| 409    | `DUPLICATE_EMAIL`        | Email already belongs to another contact                                  |
| 412    | `VERSION_CONFLICT`       | `If-Match` is stale                                                       |
| 413    | `PAYLOAD_TOO_LARGE`      | Body over 16 KB                                                           |
| 415    | `UNSUPPORTED_MEDIA_TYPE` | Body that isn't `application/json`                                        |
| 422    | `VALIDATION_FAILED`      | Valid JSON that breaks field rules. Every failing field is listed at once |
| 428    | `PRECONDITION_REQUIRED`  | `PUT` without `If-Match`                                                  |
| 429    | `RATE_LIMITED`           | Too many login attempts. See `Retry-After`                                |
| 500    | `INTERNAL_ERROR`         | Unexpected error. Details are logged, never returned                      |

</details>

<details>
<summary><strong>Other HTTP behaviour</strong></summary>

- `Cache-Control: no-store` on every response, because contacts are personal data.
- The request body limit is 16 KB.
- The request timeout is 30s (slow-loris/DDoS protection).
- **Security headers (helmet) on every response:**
  - a strict Content-Security-Policy: same-origin only, no inline scripts, `frame-ancestors
'none'`, `object-src 'none'`
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`
  - HSTS in production

</details>

## Operability

### Health probes

| Probe     | Path                | Checks                      | When it fails                                                                                                                                   |
| --------- | ------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Liveness  | `/api/health`       | the process only            | The orchestrator restarts the instance                                                                                                          |
| Readiness | `/api/health/ready` | MongoDB `ping` (2s timeout) | `503`. On Cloud Run it's the **startup** probe: a new instance gets no traffic until it passes, and a revision that never passes isn't deployed |

- **Liveness doesn't check the database on purpose.** Otherwise a MongoDB outage would make the
  orchestrator restart every instance, which wouldn't help.
- **Readiness turns off by itself during shutdown.** Fastify answers new requests with 503, so
  traffic drains before the process exits.
- **Cloud Run has no ongoing readiness probe.** If MongoDB fails after startup, instances stay in
  service and database requests return 5xx until it recovers. On Kubernetes the same endpoint
  would take the instance out of the load balancer instead.

<details>
<summary><strong>Logging</strong></summary>

- **Output:** structured JSON (pino) to stdout, ready for any log shipper. In dev it's
  pretty-printed.
- **Levels:**
  - `error` is used only for 5xx and unexpected errors (with stack). Alerting on `error` means
    "something is broken".
  - Expected 4xx (401, 422, 409…) log at `info`. Their error code is at `debug`.
- **Health probes aren't logged.** Orchestrators call them every few seconds.
- **Redaction as a safety net:** cookies, `Authorization`, `Set-Cookie`, and any `password`,
  `passwordHash` or `token` field are replaced with `[redacted]`, at the top level or one level
  down.
- **Cloud Logging format outside development:** `severity` (INFO, WARNING, ERROR, CRITICAL),
  `message`, and an ISO `time`. Google Cloud Logging then shows the right level and summary
  without any parsing config.

</details>

<details>
<summary><strong>Process lifecycle</strong></summary>

- **Startup** fails fast on:
  - invalid config
  - an unreachable MongoDB (5s)
  - pending migrations
- **SIGTERM / SIGINT:**
  1. Stop accepting connections.
  2. Let in-flight requests finish.
  3. Close the MongoDB pool.
  4. Exit 0.

  If that takes more than 10s, the process force-exits with code 1.

</details>

## Web UI

| Route                | Page                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------- |
| `/login`             | Sign in. Afterwards returns to `?next=` (same-site paths only, to avoid an open redirect) |
| `/contacts`          | List: search, sort, page and page size, all kept in the URL                               |
| `/contacts/new`      | Create                                                                                    |
| `/contacts/:id`      | Detail, with Edit and Delete                                                              |
| `/contacts/:id/edit` | Edit, with conflict resolution                                                            |

- **No duplicate submissions.** Submit buttons are disabled while a request is in flight, and
  handlers ignore re-entry, so a double click or a second Enter can't send two requests.
- **Destructive actions need confirmation.** Delete uses a native modal `<dialog>`, with focus
  starting on Cancel. Leaving a form with unsaved changes asks first, both for in-app navigation
  (`useBlocker`) and for tab close or reload (`beforeunload`).
- **State survives navigation and refresh.**
  - Search (debounced 300ms, using `replace` so typing doesn't flood history), sort, page and
    page size live in the URL. Defaults are left out to keep URLs short, and hand-edited
    invalid values fall back to defaults instead of causing an API 400.
  - "Back to contacts" returns to the exact list view the user came from.
  - A page past the end jumps to the last page.
- **Accessibility:**
  - semantic landmarks and a skip link
  - every input has a label; hints and errors are tied to it with `aria-describedby`
  - `aria-invalid` on fields with errors
  - sortable headers are buttons with `aria-sort`
  - result counts and toasts are announced through live regions
  - visible focus rings, 44px targets, `prefers-reduced-motion` respected
  - light and dark themes with AA contrast, following the system setting
  - a unique `<title>` for each page
- **Responsive.** At phone widths the table becomes labelled cards and the form goes to one
  column, with no horizontal scrolling at 375px.
- **Privacy.** The session token is never visible to JavaScript (httpOnly cookie). Sign out clears
  every cached query.

## Data layer

### Why MongoDB

- **A contact is one self-contained document.** Tags are a small embedded array, so there are no joins,
  and every read and write touches exactly one document.
- Every write touches one document, and MongoDB applies a single-document write atomically and in isolation
  (readers see the old or the new version, never half). Both correctness rules are single atomic
  operations: email uniqueness through a unique index, and optimistic concurrency by matching `{ _id, version }`.
  Durability comes from the journal, flushed every 100 ms by default, so a hard crash can lose the last fraction of a second
  of acknowledged writes. No multi-document transactions are needed.
- **The schema is still enforced:** the API validates business rules, and a `$jsonSchema` validator on
  the collection catches malformed writes from bugs or manual edits.
- **Trade-off:** Postgres would fit equally well, with ACID transactions across rows and tables
  out of the box (MongoDB's multi-document transactions need a replica set). It would win if
  contacts gained relationships (companies, shared address books), writes that must change several
  records together, or reporting needs. None of those are in the brief.

<details>
<summary><strong>Document shape</strong></summary>

```ts
{
  _id: string,          // UUID v4, generated by the app; also the public `id`
  firstName, lastName, email: string,   // as entered (trimmed), for display
  phone?: string,
  tags: string[],       // trimmed, de-duplicated, original order kept
  version: number,      // starts at 1, +1 on every update
  createdAt, updatedAt: Date,           // BSON dates, always UTC
  firstNameKey, lastNameKey, emailKey   // normalized copies for search/sort/uniqueness
}
```

The `*Key` fields are case-folded, accent-stripped and whitespace-collapsed. "José", "jose" and
"JOSE" therefore match each other in search, sort and email uniqueness, with plain indexes and no
per-query collation. The original fields keep exactly what the user typed.

</details>

### Indexes

They are created by migration `001-contacts-collection`.

| Index                   | Keys                                 | Serves                                              |
| ----------------------- | ------------------------------------ | --------------------------------------------------- |
| `uniq_emailKey`         | `{ emailKey: 1 }` **unique**         | Email uniqueness, email prefix search, `sort=email` |
| `lastName_firstName_id` | `{ lastNameKey, firstNameKey, _id }` | `sort=lastName` (default), last-name prefix search  |
| `firstName_lastName_id` | `{ firstNameKey, lastNameKey, _id }` | `sort=firstName`, first-name prefix search          |
| `createdAt_id`          | `{ createdAt, _id }`                 | `sort=createdAt`                                    |
| `updatedAt_id`          | `{ updatedAt, _id }`                 | `sort=updatedAt`                                    |

- **Deterministic sorting.** Every sort ends with a unique key (`_id`, or the unique
  `emailKey`), so ties like two identical names always come back in the same order and pages
  don't repeat or skip rows. Descending sorts read the same index backwards. Tests use `explain()`
  to check that no sort falls back to sorting in memory.
- **Search.** Each word of `q` must be the start of the first name, last name or email ("jo sm"
  finds "John Smith"). Words are matched as escaped, anchored prefixes on the normalized `*Key`
  fields, so each one is an index range scan. At most 5 words are used.
  - _Not chosen:_ `$text` (whole words only, no as-you-type prefixes) and unanchored `/foo/i`
    regexes (full collection scan). Substring or fuzzy search would need Atlas Search or a search
    engine.
- **Not indexed:** `tags` and `phone`. The brief doesn't search or filter on them, and every index
  slows down writes.

### Concurrency and transaction boundaries

| Operation | Atomic unit                                                                                                 | Race behaviour                                                                                                                                                                            |
| --------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create    | one `insertOne`                                                                                             | Two inserts with the same email: the unique index rejects one (E11000), which becomes `DuplicateEmailError`. Tested with 10 parallel creates: exactly 1 succeeds.                         |
| Update    | one `findOneAndUpdate({ _id, version }, { $set, $inc })`                                                    | A stale `version` matches nothing. A second read then tells "changed" (`VersionConflictError`, with the current version) apart from "gone" (`ContactNotFoundError`).                      |
| Delete    | one `deleteOne({ _id[, version] })`                                                                         | Same matching as update when a version is given.                                                                                                                                          |
| List      | `find` and the count run in parallel (`estimatedDocumentCount` without a search, `countDocuments` with one) | Two separate reads, so `total` can be briefly inconsistent with `items` while writes land. The unfiltered count comes from collection metadata (O(1)); see [Load testing](#load-testing). |

<details>
<summary><strong>Migrations</strong></summary>

- **Running them.** `npm run db:migrate` applies pending migrations in order and records each one
  in the `_migrations` collection. In production this runs as its own release step, before new
  instances start.
- **The server checks first.** It refuses to start if migrations are pending, rather than serving
  against a schema it doesn't expect.
- **Every migration must be idempotent.** `createIndex`, `collMod`, and backfills that check
  before writing are all safe to re-run. Concurrent runners (two pods starting together) and
  retries after a crash are then safe without a distributed lock. Tests run each migration twice.
- **Applied migrations are never edited.** Changes always go in a new numbered file.

</details>

<details>
<summary><strong>Seed data</strong></summary>

```bash
npm run db:migrate
npm run db:seed -- --count 500 --seed 42 --reset
```

| Flag               | Default | Meaning                                                                           |
| ------------------ | ------- | --------------------------------------------------------------------------------- |
| `--count`          | `200`   | Number of contacts to generate (1 to 1,000,000)                                   |
| `--seed`           | `42`    | Faker seed. The same seed gives the same people, emails and tags                  |
| `--reset`          | off     | Delete all contacts first. Without it, rows are added, and duplicates are skipped |
| `--skip-demo-user` | off     | Contacts only, no demo login. For shared or production databases                  |

- **Generated with [@faker-js/faker](https://fakerjs.dev)**, mixing English, German, Spanish and
  French names.
- **The data has deliberate variety:**
  - about 30% of contacts have no phone, and about 25% have no tags
  - timestamps are spread over the past year
  - about 60% of contacts look edited (`updatedAt` > `createdAt`, `version` 2–6)
  - three identical "Alex Morgan" and two identical "Sam Lee" contacts
- **Rows go through the same `buildContactDoc()` normalization as API writes**. Emails get a
  per-row suffix (`name.123@domain`) to guarantee uniqueness.
- **Demo user:** every run also creates (or resets the password of) the demo login from
  `SEED_USER_EMAIL` / `SEED_USER_PASSWORD`. `--reset` never deletes users.
- **Guards:** it refuses to run when `NODE_ENV=production` or when migrations are pending.
- **Determinism:** the same `--seed` repeats the people, but timestamps are relative to "now",
  so they shift between days. Tests pass a fixed `refDate`.

</details>

## Testing

```bash
npm run db:up        # MongoDB, for the API and e2e tests
npm test             # API integration + web unit/integration (≈ 10s)
npm run test:e2e     # Playwright: real stack in Chromium (≈ 20s)
```

Each layer tests what it's best placed to catch:

| Layer                      | Tool                                  | Tests | Runs against                                                        |
| -------------------------- | ------------------------------------- | ----- | ------------------------------------------------------------------- |
| API integration            | Vitest + `app.inject()`               | 161   | Real MongoDB (a throwaway database per test file)                   |
| Web unit + integration     | Vitest + Testing Library + MSW, jsdom | 53    | The whole app (real routes and pages) against an in-memory fake API |
| End-to-end + accessibility | Playwright + axe-core                 | 13    | API + MongoDB + the production UI build, in Chromium                |

**Security tests** (in all three layers, so a change that weakens a protection fails CI):

- **NoSQL operator injection** (`api/test/security.test.ts`): login bypasses like
  `{"email":{"$ne":null}}`, operator values on create and update, `$where` fields, objects in the
  query string, operator ids and regex characters in search are all rejected or treated literally.
- **Stored XSS:** contacts whose fields contain `<img onerror>`, `<script>`, `<svg onload>` and
  `javascript:` payloads. The API returns them verbatim as JSON with `nosniff` and a strict CSP.
  The UI renders them as text on the detail page, list, search, edit form and page title
  (`web/test/xss.test.tsx`). A real Chromium run confirms no script runs and no dialog opens
  (`e2e/security.spec.ts`). A deliberate `dangerouslySetInnerHTML` makes the web test fail; that
  was checked.
- **Lint guard:** ESLint rejects `dangerouslySetInnerHTML`, `innerHTML`/`outerHTML` assignment,
  `insertAdjacentHTML`, `document.write`, `eval` and `new Function` in the web app.

<details>
<summary><strong>API integration (<code>api/test</code>)</strong></summary>

The API tests use the real MongoDB from docker-compose. Each test file creates its own
`contacts_test_<random>` database, migrates it, and drops it afterwards, so tests are isolated
and can run in parallel. A real engine is used to validate uniqueness races, validator behaviour
and query plans.

- migrations: idempotent, expected indexes, validator rejects malformed docs
- repository: input normalization, case-insensitive email uniqueness, concurrent duplicate
  creates, versioned update/delete (including two concurrent updates on the same version),
  NotFound vs Conflict
- list: deterministic sort including exact-name ties, gap-free pagination, prefix and
  accent-insensitive search, regex escaping, index usage via `explain()`
- HTTP API: every route's success path and headers (`Location`, `ETag`, `Cache-Control`), each
  field rule (422 with field-level details), duplicate email (409), malformed JSON (400), 413,
  415, every invalid query parameter (400), If-Match required, stale or unsupported (428, 412,
  400), conditional delete, correlation id reuse and replacement, unknown route 404, and a 500
  that hides internal details
- auth: scrypt hash and verify, salting; login cookie attributes, and the token never appearing
  in the body; case-insensitive email; identical 401 for a wrong password or an unknown email;
  `me` with a valid, missing, tampered, bearer-only, expired, wrong-audience or wrong-issuer
  token, or a deleted user; logout clears the cookie; 429 after the limit; every contacts route
  returns 401 without a session, before body validation
- seed: deterministic output, every generated row valid, unique emails, planted ties, batched
  insert, duplicate skip on re-run, reset
- OpenAPI: the committed `api/openapi.json` matches the code (drift check); every path, cookie
  security, the If-Match parameter, ETag and Location headers, error responses
- operability: readiness 200 with MongoDB and 503 without it (liveness stays 200); redaction;
  access-log shape with no query string; log levels by status; health probes not logged

</details>

<details>
<summary><strong>Web (<code>web/test</code>)</strong></summary>

These tests render the **whole app**: the real route table in a memory router, the real
providers, and the real pages. API calls go to an in-memory fake API built with MSW
([`web/test/fakeApi.ts`](web/test/fakeApi.ts)). It follows the real contract: the error
envelope, ETag/If-Match, and 401, 404, 409, 412 and 428. Every request is recorded, so tests can
assert on what was sent (e.g. "exactly one POST", "If-Match was `"2"`"). The tests use queries
by role and label, the way a user and assistive technology find things.

- **unit:**
  - form conversion (trimming, phone formatting, tag de-duplication)
  - client validation messages, word for word the same as the API's
  - the fetch client's mapping of 422, 502 and network errors
  - the open-redirect guard on `?next=`
- **auth:**
  - a signed-out deep link goes to sign-in and back to the same URL
  - wrong password and missing fields
  - an unsafe `next` is ignored
  - a session that expires mid-use leads to sign-in with the page remembered
  - sign out
- **list:**
  - empty and no-match states, the announced result count
  - search is debounced into the URL (one request for three keystrokes)
  - sort and page live in the URL, with `aria-sort`
  - invalid URL parameters fall back to defaults
  - a 500 shows a reference id, and retry recovers
- **create and edit:**
  - the error summary is focused and no request is sent
  - field errors update live
  - success and duplicate-email 409
  - **only one POST for repeated clicks and Enter**
  - unsaved-changes guard
  - edit sends If-Match
  - **conflict: shows the other person's fields, keeps mine; overwrite sends the new If-Match;
    "use theirs" resets the form**
  - deleted while editing; not found
- **detail and delete:**
  - Cancel deletes nothing, and focus starts on Cancel
  - delete sends If-Match and returns to the list the user came from
  - a 412 on delete shows the latest version instead of deleting

</details>

<details>
<summary><strong>End-to-end (<code>e2e/</code>)</strong></summary>

Playwright starts an isolated stack: the API on :3100 and the **production UI build** on :5174
(`vite preview`). It uses its own `contacts_e2e` database, migrated and seeded fresh with a
fixed seed on every run, and its own test login. It never touches the dev servers or dev data.

- **Full journey:** sign in, create, find through search (which survives a reload), edit, then
  delete, which returns to the same search.
- **Deep link:** a signed-out link to `/contacts?sort=email&page=2` comes back to exactly that
  view after sign-in.
- **Two people, one contact:** two browser sessions edit the same contact. The second sees the
  first person's change in the conflict panel, keeps their own edit, and can overwrite. No
  silent lost update.
- **Accessibility:** an axe-core scan (WCAG 2.1 A/AA) of the sign-in page, the list, the form
  with errors, and the detail page with the delete dialog open, **in light and dark themes**.
  The test fails on any serious or critical violation; there are currently none.
- **Phone width:** no horizontal scrolling at 375px.

</details>

<details>
<summary><strong>Not covered yet</strong></summary>

- **Cross-browser e2e.** Only Chromium runs today. Firefox and WebKit are one line each in
  `playwright.config.ts`, at the cost of longer runs.
- **Coverage reporting** (`@vitest/coverage-v8`), which belongs in CI.

</details>

## Load testing

k6 runs against the production image, limited to one Cloud Run instance (1 vCPU, 512 MiB), with
100,000 seeded contacts: `npm run load:smoke`, `load:test`, `load:stress`, `load:soak`, `load:contention`, `load:login`,
`load:capacity`.

- **Main mix** (about 28 req/s, 50 users): every target met, 0% errors, list p95 58 ms, detail p95 8 ms.
- **Contention** (30 users saving one contact): 2,492 saves and 27,056 clean 412s. Every save moved the
  version by exactly 1, so no updates were lost.
- **Capacity** (request rate raised until p95 > 500 ms): about 650 req/s with MongoDB uncapped (the
  app's one vCPU is the limit), and about 50 req/s with MongoDB capped at 1 vCPU, where deep offset
  pages (6–9 s each) are the limit.
- **Found and fixed:** the unfiltered list count was a full collection scan. Switching to
  `estimatedDocumentCount()` cut MongoDB CPU from 156% to 35%.

Scenarios, targets, full results and measured limits: [docs/LOAD-TESTING.md](docs/LOAD-TESTING.md).

## Deployment

**Production:** one Cloud Run service (the API also serves the built UI, on one origin) plus MongoDB on
a free-tier Compute Engine VM, reached over the private network. Secrets live in Secret Manager.

- **Pipeline:** CI passes on `main` → GitHub Actions (Workload Identity Federation, no stored keys) builds
  the image → Artifact Registry → migrations run as a Cloud Run Job → new revision behind startup and
  liveness probes → smoke test.
- **Image:** multi-stage, non-root, production dependencies only (about 54 MB), no npm.
- **Hardening:** MongoDB unreachable from the internet, SSH only through Identity-Aware Proxy, deploy
  credentials limited to the `production` environment on `main`, no default logins.

One-time setup scripts, the MongoDB VM, Compass access, the custom domain and the security checklist:
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Design decisions and trade-offs

- **Monorepo with a `shared` package.** The UI and API share contract types and the
  same validation schemas. Client-side validation then matches the server's rules, while the API
  stays the source of truth.
- **The UI and API share one origin everywhere.** In dev, Vite proxies `/api`. In production,
  the API serves the built UI. There's no CORS anywhere, and the SameSite=Strict cookie and the
  CSRF reasoning hold in both. The trade-off: UI and API deploy together. A CDN could serve the
  hashed assets later without changing that.
- **The official mongodb driver, not Mongoose.** Queries, indexes and atomic writes stay explicit and
  visible. Validation lives in the API's JSON Schemas, not in an ODM layer as well. Keeps total package lighter.
- **Contract-first with TypeBox in `shared`.** One schema produces Fastify validation, response
  serialization (which also stops server-only fields from leaking), TypeScript types, the
  OpenAPI document, and the UI's validation. The alternative was Zod. It's popular, but
  it needs a converter to produce JSON Schema for Fastify and OpenAPI. TypeBox _is_ JSON Schema.
- **`PUT` is a full replacement, and there's no `PATCH`.** The UI always edits the whole form,
  and replacement keeps the semantics obvious: an omitted `phone` means "no phone". PATCH
  (merge-patch) would be the next addition for partial-update clients.
- **The repository returns domain errors, not HTTP errors.** The HTTP layer decides
  status codes, and the data layer can be tested without HTTP.
- **Offset pagination**, because the brief specifies `page`/`pageSize`. Deep pages cost
  `O(skip)`. At scale I'd switch to keyset (cursor) pagination on the same indexes.
- **No UI component library.** About 700 lines of plain CSS and a handful of small components
  built on native elements (`<dialog>`, `<table>`, `<input>`) keep the bundle and the
  accessibility behaviour under our control. A design system (Radix, MUI) is worth adopting
  once the UI grows past a few screens.
- **TanStack Query for server state, not Redux or Context.** Caching, de-duplication, retries
  (network and 5xx only, never 4xx) and stale-while-revalidate come built in. The URL holds view
  state, and local component state holds form drafts, so no global store is needed.
- **The whole app is rendered in UI tests, with MSW at the network edge.** Hooks and API
  modules aren't mocked, so the tests cover the same wiring users hit, and they keep passing
  through refactors. The fake API follows the real contract, and the e2e tests then check the
  real API too.
- **E2E runs the production build.** The bundle that ships is the bundle that's tested. Vite 8
  also refuses to start a second dev server for the same project, so this keeps e2e runnable
  while a dev server is open.
- **Validation on submit, not on blur.** An error appearing on blur shifts the layout, and can
  move the Save button away mid-click (this happened while testing). After the first submit,
  messages update live.
- **Bundle: 133 KB gzipped**, most of it TypeBox's runtime validator, React Router and TanStack
  Query. Acceptable for an internal tool. Route-level code splitting is a next step if bundle size gets too large.
- **Stateless JWT sessions, not server-side/db based sessions.** No session store to run, and every API
  instance can verify a request on its own. The cost is that a token can't be revoked before it
  expires: logout clears the browser's cookie, but a copied token keeps working until `exp`
  (1 hour by default). Fixes, if needed: shorter access tokens plus a refresh token, or a
  per-user `tokenVersion` checked on each request (one indexed read).
- **No refresh tokens.** When the session expires, the user signs in again. The UI catches the
  401 and sends them to the login page, keeping the page they were on.
- **scrypt at N=2^15 (32 MiB, about 50ms).** OWASP's minimum is N=2^17 (128 MiB). I chose a
  lower memory cost so a burst of logins can't exhaust a small container. Raising it is a
  config change, because the parameters are stored with each hash. With a native build
  available, argon2id would be the first choice.
- **The rate limit is in memory, per instance.** That's fine for one instance. With more, the
  counter needs a shared store (`@fastify/rate-limit` supports Redis, e.g. Memorystore), or the
  limit should move to the edge (Cloud Armor).
- **UUID v4 ids.** Random UUIDs spread inserts across the `_id` index instead of appending at one
  end. That doesn't matter at this scale. UUID v7 would keep insert order if it ever did.

## What I'd do next

These were left out on purpose, to stay within the time box. Grouped by area; within each group,
roughly in the order I'd tackle them.

**Accounts and security**

1. **Rate limit the whole API.** Today only `POST /api/auth/login` is limited. Add a per-user
   limit on every route, Cloud Armor at the edge, and a Memorystore-backed store once there's more
   than one instance.
2. **Roles and permissions:** read-only users, and a support / superadmin role for customer
   support. The UI already handles 401; 403 would follow the same pattern.
3. **A users API and user features:** manage accounts over the API instead of `user:create`
   (list, invite, deactivate, change password, profile).
4. **A sign-up flow**, with email verification and password reset.
5. **Session revocation:** a per-user `tokenVersion` checked on each request, or short access
   tokens plus refresh tokens. Today a copied token stays valid until it expires (1 hour).
6. **Secret rotation:** rotate `JWT_SECRET` without signing everyone out (key ids, accept old and
   new during a grace period), and the MongoDB passwords, on a schedule.
7. **Auditing:** an append-only log of who created, changed or deleted what, and when.

**Data and API**

8. **Keyset (cursor) pagination.** Deep offset pages are the biggest measured limit: about 500 ms
   at skip 97,500 of 100k, and with MongoDB on 1 vCPU they cap capacity at about 50 req/s. The
   indexes already support it.
9. **Soft delete and restore:** a `deletedAt` field and a "recently deleted" view instead of
   permanent deletes.
10. **A tags API and standardized tags:** list tags with counts, rename or merge them, and keep
    their spelling and case consistent.
11. **Bulk create and edit via CSV:** import with a preview and per-row errors, and export.
    Large files are processed asynchronously, through a queue (Cloud Tasks) and/or Pub/Sub, so an
    import doesn't tie up a web request or an instance.
12. **Contact pictures:** uploads to a storage bucket (Cloud Storage or another blob store),
    served through signed URLs.
13. **Integrations with other contact software** (Google Contacts, Microsoft 365) through OAuth:
    import and sync.
14. **Database replicas:** a MongoDB replica set for failover, reads that don't load the primary,
    backups without load on the primary, and transactions if they're ever needed.
15. **AI features, if they earn their place:** duplicate detection and merge suggestions, natural
    language search, or cleaning up imported data.
16. **`PATCH`** for clients that want partial updates.
17. **A UI redesign**, probably on a design system (Radix, MUI) now that it's past a few screens.
18. **A day/night mode toggle.** Today the theme follows the system setting only.
19. **Route-level code splitting**, and removing the one harmless 404 refetch after a delete.

**Platform and operations**

20. **Infrastructure as code** (Terraform) for the one-time GCP setup: APIs, Artifact Registry,
    secrets, service accounts, Workload Identity Federation, Cloud NAT. Then the environment can
    be rebuilt and reviewed like code.
21. **A staging environment** that deploys before production, with its own database, so changes
    and load tests run somewhere other than production.
22. **Metrics, tracing and dashboards:** OpenTelemetry (HTTP and MongoDB auto-instrumentation),
    Grafana (or Cloud Monitoring) dashboards, and alerts on 5xx rate, latency and readiness.
23. **Wider testing:** Firefox and WebKit in Playwright, coverage reporting in CI, the k6 smoke
    run in CI, and a scheduled load run against staging.

**Known gaps:**

- Only login is rate limited, and that limit is per instance, in memory. Production caps Cloud
  Run at one instance, so it's exact today (item 1).
- No roles: every signed-in user can do everything (item 2).
- Sessions can't be revoked server-side before they expire (item 5).
- No audit trail, and deletes are permanent (items 7 and 9).
- Deep offset pages are slow, and on a small database they set the capacity (item 8).
- MongoDB is a single node: if the VM is down, the app is down. Backups are the only copy (item 14).
- No metrics, tracing or dashboards (item 22).
- `npm test` needs MongoDB running locally (`npm run db:up`). CI provides it as a service container.
- After a successful delete, the detail query refetches once (a harmless 404) before the page
  navigates away (item 19).
- Search matches the start of names and emails only, by choice. Prefix search is what people
  type when looking someone up, and anchored prefixes can use the existing indexes. A
  "contains" search can't, so it would scan the whole collection on every keystroke.
