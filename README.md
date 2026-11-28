# Contacts Manager

A small, production-minded contacts manager built as a take-home assessment. It has a React UI, a
Fastify REST API and MongoDB storage, all written in TypeScript.

> **Status:** all 8 planned steps are done. See [Progress](#progress), and
> [What I'd do next](#what-id-do-next) for what was left out on purpose.

**Quick start (only Docker needed):** `docker compose --profile dev up`, then open
http://localhost:5173 and sign in with the demo login from `api/.env.example`. This runs MongoDB,
the API and the client in containers, with live reload. See
[Run in Docker](#run-in-docker-no-local-nodejs).

## Tech stack

| Layer    | Choice                                          | Why                                                                                                                                                                       |
| -------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Language | TypeScript (strict) everywhere                  | The API, UI and shared contract use one type system, so client and server can't drift apart.                                                                              |
| API      | Fastify 5                                       | Validates and serializes with JSON Schema, which also produces the OpenAPI spec. Fast, and has structured logging (pino) built in.                                        |
| UI       | React 19 + Vite, React Router 7, TanStack Query | React Router's data router (URL state, unsaved-changes guard) and TanStack Query (server-state cache, retries, keep-previous-page). Plain CSS, with no component library. |
| Database | MongoDB 7 (official `mongodb` driver)           | See [Why MongoDB](#why-mongodb).                                                                                                                                          |
| Tooling  | npm workspaces, ESLint, Prettier, Vitest        | Uses only what npm provides, with no extra monorepo tool to learn.                                                                                                        |

## Repository layout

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

### Run in Docker (no local Node.js)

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

- **Startup order is enforced:** dependencies, then setup, then the API is healthy, then the
  client. The first run also fills the `node_modules` volumes with `npm ci` (about 20s
  here); later runs start in a few seconds.
- **Live reload:** editing `api/src` restarts the API, and editing `web/src` hot-updates the
  page. Both were checked working through the container mounts.
- **Host `node_modules` are never used** inside the containers. They hold macOS/Windows
  binaries (esbuild, rolldown) that don't run on Linux. Run `docker compose --profile dev down
-v` to wipe the Linux volumes, e.g. after a dependency change if `npm ci` misbehaves.
- **Ports clash** with `npm run dev` on your machine. Stop one, or move the containers with
  `DEV_API_PORT=3400 DEV_WEB_PORT=5400 docker compose --profile dev up`.
- **The dev database is shared** with the host setup (the same `contacts` database in the same
  `mongo` container), so the two setups see the same data.
- **Stop it** with Ctrl+C, or `npm run docker:dev:down`. That also stops MongoDB; its data
  stays in the volume.

The production image is a separate profile (`--profile app`, on :8080). See
[Production image](#production-image).

### Scripts (run from the repo root)

| Script                    | What it does                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------- |
| `npm run dev`             | Builds `shared`, runs migrations, then runs all three packages in watch mode                      |
| `npm run build`           | Production build of every package                                                                 |
| `npm run typecheck`       | `tsc --noEmit` in every package                                                                   |
| `npm run lint`            | ESLint across the repo                                                                            |
| `npm run format`          | Prettier write (`format:check` for CI)                                                            |
| `npm test`                | API + web unit/integration tests (API tests need MongoDB, see [Testing](#testing))                |
| `npm run test:e2e`        | Playwright end-to-end and accessibility tests against the real stack                              |
| `npm run db:up / down`    | Start or stop the local MongoDB container                                                         |
| `npm run docker:dev`      | MongoDB + API + client in containers with live reload ([details](#run-in-docker-no-local-nodejs)) |
| `npm run docker:dev:down` | Stop and remove the dev containers (data volumes are kept)                                        |
| `npm run load:smoke` …    | k6 load tests against the production image. See [Load testing](#load-testing)                     |
| `npm run db:migrate`      | Apply pending migrations to `MONGO_URL`                                                           |
| `npm run db:seed`         | Insert fake contacts. See [Seed data](#seed-data)                                                 |
| `npm run openapi`         | Regenerate `api/openapi.json` (`-- --check` fails if it's out of date)                            |

### Configuration

The API reads only environment variables, and an invalid value stops it at startup.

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

## API

Every route is under `/api`. Request and response schemas are defined once, as TypeBox schemas in
[`shared/src/contacts.ts`](shared/src/contacts.ts). The UI will reuse the same schemas for
client-side validation.

**OpenAPI 3.1 contract:** [`api/openapi.json`](api/openapi.json). It's generated from those route
schemas and committed. Every route has tags, cookie security, documented headers (`If-Match`,
`ETag`, `Location`, `Set-Cookie`) and a description for each error status. In dev, browse it at
**http://localhost:3000/api/docs** (Swagger UI). Sign in with `POST /api/auth/login` from the UI;
the browser keeps the cookie, so "Try it out" then works on the contacts routes.

| Method | Path                | Auth | Success                                 | Errors                            |
| ------ | ------------------- | ---- | --------------------------------------- | --------------------------------- |
| POST   | `/api/auth/login`   | –    | `200` session, sets cookie              | 401, 422, 429                     |
| POST   | `/api/auth/logout`  | –    | `204`, clears cookie                    |                                   |
| GET    | `/api/auth/me`      | ✔    | `200` session                           | 401                               |
| GET    | `/api/contacts`     | ✔    | `200` page of contacts                  | 400, 401                          |
| POST   | `/api/contacts`     | ✔    | `201` contact, `Location`, `ETag`       | 400, 401, 409, 413, 415, 422      |
| GET    | `/api/contacts/:id` | ✔    | `200` contact, `ETag`                   | 400, 401, 404                     |
| PUT    | `/api/contacts/:id` | ✔    | `200` contact, new `ETag`               | 400, 401, 404, 409, 412, 422, 428 |
| DELETE | `/api/contacts/:id` | ✔    | `204`                                   | 400, 401, 404, 412                |
| GET    | `/api/health`       | –    | `200 { "status": "ok" }` (liveness)     |                                   |
| GET    | `/api/health/ready` | –    | `200` / `503` readiness (pings MongoDB) |                                   |

### Authentication

Accounts are provisioned, with no sign-up.

- **Locally:** `npm run db:seed` creates or resets a demo login. Its credentials are in
  [`api/.env.example`](api/.env.example) (`SEED_USER_EMAIL` / `SEED_USER_PASSWORD`).
- **Production:** the demo login never exists, because the seed script refuses to run there. Create
  real accounts with `npm run user:create -- --email you@example.com --name "Your Name"`, pointed
  at the production database through the SSH tunnel. The password is typed at a hidden prompt
  (min 12 characters, entered twice), never passed as an argument, and only its scrypt hash is
  stored. Running it again for the same email resets that user's password.

```bash
curl -c jar.txt -X POST localhost:3000/api/auth/login \
  -H 'content-type: application/json' -d '{"email":"…","password":"…"}'
curl -b jar.txt 'localhost:3000/api/contacts?q=smith'
```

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
- **Claims are minimal:** `sub` (user id), `iat`, `exp`, `iss=contacts-api`, `aud=contacts-web`.
  Verification pins the algorithm, issuer and audience, which rejects `alg: none` and tokens
  minted for another service.
- **Cookie only.** An `Authorization: Bearer` header is not accepted. Supporting it would mean
  handing the token to JavaScript at login, which undoes the point of `HttpOnly`. Scripts can use
  a cookie jar, as in the curl example above.
- **CSRF protection** comes from two things together:
  - `SameSite=Strict`: browsers never attach the cookie to a request started by another site.
  - JSON only: the API parses only `application/json`. A cross-site HTML form can only send
    `x-www-form-urlencoded`, `multipart` or `text/plain`, and those get 415. JSON can only come
    from same-origin `fetch`.

  A CSRF token would add a third layer, which is worth adding if the API is ever served
  cross-origin.

- **No roles.** Any signed-in user can do everything, so the only auth failure is 401.

**Login hardening**

- **Passwords are hashed with scrypt** from Node's standard library, with a per-user random salt.
  The parameters are stored with each hash so they can be raised later.
- **Unknown emails cost the same as wrong passwords.** One scrypt verification always runs, and
  the error is the same `INVALID_CREDENTIALS` either way. Timing and messages therefore don't
  reveal which emails have accounts.
- **Rate limited:** `LOGIN_RATE_LIMIT_PER_MINUTE` (default 10) attempts per IP per minute, then
  `429` with `Retry-After`.
- **Bounded cost:** passwords longer than 256 characters are rejected before hashing, so a huge
  password can't tie up the server.

**Where each check happens**

- **Contacts routes** check the session in an `onRequest` hook. An unauthenticated request is
  rejected with 401 before its body is parsed or validated.
- **`/auth/me`** also looks the user up in the database. A deleted account is signed out (with
  the cookie cleared) at its next page load.

### Contact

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

### Listing: `GET /api/contacts?q=&page=&pageSize=&sort=&order=`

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

### Errors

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

- **400 vs 422.** 400 means the request itself is malformed (syntax, URL, headers). 422 means
  the JSON was understood but the data is invalid. The UI shows 422 `details` next to each field.
- **`details` field paths:** body fields are bare (`email`, `tags.1`). Other locations are
  prefixed: `query.pageSize`, `path.id`, `header.if-match`.
- **Same messages on both sides.** The formatter is shared
  ([`shared/src/validation.ts`](shared/src/validation.ts)), and TypeBox's browser-side errors
  have the same shape as Ajv's. Client and server will therefore show identical messages.

### Correlation IDs

- **Every response carries `x-correlation-id`.** The same id appears in the error body and on
  every log line for that request (`correlationId`).
- **A caller can supply its own.** A safe incoming id (≤ 64 chars of `[A-Za-z0-9._:-]`, e.g.
  from a gateway or the browser) is reused. Anything else is replaced with a new UUID, so a
  header can't inject into logs.

### Other HTTP behaviour

- `Cache-Control: no-store` on every response, because contacts are personal data.
- The request body limit is 16 KB.
- The request timeout is 30s (slow-loris protection).
- **Security headers (helmet) on every response:**
  - a strict Content-Security-Policy: same-origin only, no inline scripts, `frame-ancestors
'none'`, `object-src 'none'`
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`
  - HSTS in production

  The production build was checked in a real browser with no CSP violations. The Swagger UI
  keeps its own CSP.

## Operability

### Health probes

| Probe     | Path                | Checks                      | When it fails                                                  |
| --------- | ------------------- | --------------------------- | -------------------------------------------------------------- |
| Liveness  | `/api/health`       | the process only            | The orchestrator restarts the instance                         |
| Readiness | `/api/health/ready` | MongoDB `ping` (2s timeout) | `503`: the instance leaves the load balancer until it recovers |

- **Liveness doesn't check the database on purpose.** Otherwise a MongoDB outage would make the
  orchestrator restart every instance, which wouldn't help.
- **Readiness turns off by itself during shutdown.** Fastify answers new requests with 503, so
  traffic drains before the process exits.

### Logging

- **Output:** structured JSON (pino) to stdout, ready for any log shipper. In dev it's
  pretty-printed.
- **One access-log line per request:**
  `{ correlationId, method, route, path, statusCode, responseTime, userId }`
  - `path` has no query string, because `?q=` holds search terms, which are personal data.
  - `route` is the matched pattern (`/api/contacts/:id`), for grouping and dashboards.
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
- **Request bodies are never logged.**

### Process lifecycle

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

- **`uncaughtException` / `unhandledRejection`:** log `fatal`, drain, and exit 1. The
  orchestrator starts a clean instance instead of the app carrying on in an unknown state.

### Not included (yet)

- **Metrics and tracing.** The next addition would be OpenTelemetry: HTTP and MongoDB
  auto-instrumentation, exported through OTLP. That gives request rate, error rate and latency
  per `route`, plus traces keyed by the correlation id. I left it out to keep the scope down,
  and because the right exporter depends on the deployment target (step 8).

## Web UI

| Route                | Page                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------- |
| `/login`             | Sign in. Afterwards returns to `?next=` (same-site paths only, to avoid an open redirect) |
| `/contacts`          | List: search, sort, page and page size, all kept in the URL                               |
| `/contacts/new`      | Create                                                                                    |
| `/contacts/:id`      | Detail, with Edit and Delete                                                              |
| `/contacts/:id/edit` | Edit, with conflict resolution                                                            |

### How each state is handled

| State                 | What the user sees                                                                                                                                                                                                                                                                                                                            |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Loading               | Skeleton rows on first load. When paging, sorting or searching, the current page stays visible (dimmed, `aria-busy`) until the next one arrives, instead of a flash of spinner.                                                                                                                                                               |
| Empty                 | "No contacts yet", with an Add button. A search with no matches gets a different message, with Clear search.                                                                                                                                                                                                                                  |
| Validation            | Checked on submit, with the **same TypeBox schema and message formatter as the API**. Messages appear next to each field and in an error summary that is focused and links to each field. They update live once shown. The server's 422 details are shown the same way.                                                                       |
| Duplicate email       | The server's 409 is shown on the Email field.                                                                                                                                                                                                                                                                                                 |
| Conflict              | A 412 on save fetches the latest version and shows **which fields the other person changed**. The user's edits are kept. Options: _Discard mine, use theirs_ or _Overwrite with mine_. A 412 on delete reloads the contact and asks the user to review it. If the contact was deleted meanwhile, a 404 is explained and the form is disabled. |
| Authorization         | Any 401 clears the cached session, so the next render redirects to `/login?next=<current URL>` and the user returns to the same page, search and sort. A session expiring mid-use is handled the same way.                                                                                                                                    |
| Unexpected or network | A plain-language message, **Try again**, and the correlation id as a reference. Proxy 502–504 errors (API down) get their own message.                                                                                                                                                                                                        |

### Other behaviour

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
  - light and dark themes with AA contrast
  - a unique `<title>` for each page
- **Responsive.** At phone widths the table becomes labelled cards and the form goes to one
  column, with no horizontal scrolling at 375px.
- **Privacy.** The session token is never visible to JavaScript (httpOnly cookie). Sign out clears
  every cached query.

### Checked in a real browser

These flows were checked by hand in the browser at desktop width, 375px mobile, and in both
themes:

- sign-in, including deep-link return and a wrong password
- accent-insensitive search and sorting
- client validation and the focused error summary
- an edit conflict (another session saved first) resolved with "Overwrite with mine"
- delete with confirmation, returning to the filtered list
- a duplicate-email 409
- the unsaved-changes guard
- session expiry leading back to sign-in

These flows are now also covered by automated tests (see [Testing](#testing)).

## Data layer

### Why MongoDB

- **A contact is one self-contained aggregate.** Its tags are a small array inside the document,
  with no joins and no child table. Every read and write touches exactly one document.
- **Writes to a single document are atomic.** Each operation the brief needs (create, conditional
  update, conditional delete) is one atomic write. Neither correctness rule needs a multi-document
  transaction:
  - optimistic concurrency, by matching `{ _id, version }`
  - email uniqueness, by a unique index
- **The schema is enforced in two layers.** The API validates business rules. A `$jsonSchema`
  validator on the collection checks types and required fields as a backstop. Without it, a
  schemaless database would accept a bad document from a bug or a manual write.
- **Trade-off:** a relational database (Postgres) would fit just as well, and would be the better
  choice if contacts gained relationships (companies, shared address books) or reporting needs.
  Neither appears in the brief.

### Document shape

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

### Indexes

They are created by migration `001-contacts-collection`.

| Index                   | Keys                                 | Serves                                              |
| ----------------------- | ------------------------------------ | --------------------------------------------------- |
| `uniq_emailKey`         | `{ emailKey: 1 }` **unique**         | Email uniqueness, email prefix search, `sort=email` |
| `lastName_firstName_id` | `{ lastNameKey, firstNameKey, _id }` | `sort=lastName` (default), last-name prefix search  |
| `firstName_lastName_id` | `{ firstNameKey, lastNameKey, _id }` | `sort=firstName`, first-name prefix search          |
| `createdAt_id`          | `{ createdAt, _id }`                 | `sort=createdAt`                                    |
| `updatedAt_id`          | `{ updatedAt, _id }`                 | `sort=updatedAt`                                    |

- **Deterministic sorting.** Every sort ends with a unique key (`_id`, or `emailKey`, which is
  unique on its own), so the order is fully determined and pages never repeat or skip rows. A
  descending sort reads the same index in reverse. Tests use `explain()` to confirm every sort is
  served by an index with no in-memory `SORT` stage.
- **Search.** Each word of `q` must be a prefix of the first name, last name or email, so
  "jo sm" finds "John Smith". The patterns are anchored, case-sensitive regexes run against the
  pre-folded `*Key` fields, so each `$or` branch is an index range scan. Regex metacharacters in
  `q` are escaped, and at most 5 words are used.
  - _Not chosen:_ a MongoDB `$text` index. It matches whole words only (no "as you type"
    prefixes) and can't be combined with arbitrary sorts.
  - _Not chosen:_ unanchored `/foo/i` regexes, which scan the whole collection.
  - Substring and fuzzy search would need Atlas Search or a search engine. That's out of scope.
- **Not indexed:** `tags` and `phone`. The brief doesn't search or filter on them, and every index
  slows down writes.

### Concurrency and transaction boundaries

| Operation | Atomic unit                                                                                                 | Race behaviour                                                                                                                                                                            |
| --------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create    | one `insertOne`                                                                                             | Two inserts with the same email: the unique index rejects one (E11000), which becomes `DuplicateEmailError`. Tested with 10 parallel creates: exactly 1 succeeds.                         |
| Update    | one `findOneAndUpdate({ _id, version }, { $set, $inc })`                                                    | A stale `version` matches nothing. A second read then tells "changed" (`VersionConflictError`, with the current version) apart from "gone" (`ContactNotFoundError`).                      |
| Delete    | one `deleteOne({ _id[, version] })`                                                                         | Same matching as update when a version is given.                                                                                                                                          |
| List      | `find` and the count run in parallel (`estimatedDocumentCount` without a search, `countDocuments` with one) | Two separate reads, so `total` can be briefly inconsistent with `items` while writes land. The unfiltered count comes from collection metadata (O(1)); see [Load testing](#load-testing). |

- No operation spans more than one document, so no multi-document transactions are used. That
  also means the local MongoDB can run as a standalone server (transactions would need a replica
  set).
- The read after a failed conditional write is not atomic with the write. If the document is
  deleted in between, the caller gets "not found", which is still a correct answer.

### Migrations

- **Running them.** `npm run db:migrate` applies pending migrations in order and records each one
  in the `_migrations` collection. In production this runs as its own release step, before new
  instances start.
- **The server checks first.** It refuses to start if migrations are pending, rather than serving
  against a schema it doesn't expect.
- **Every migration must be idempotent.** `createIndex`, `collMod`, and backfills that check
  before writing are all safe to re-run. Concurrent runners (two pods starting together) and
  retries after a crash are then safe without a distributed lock. Tests run each migration twice.
- **Applied migrations are never edited.** Changes always go in a new numbered file.

### Seed data

```bash
npm run db:migrate
npm run db:seed -- --count 500 --seed 42 --reset
```

| Flag      | Default | Meaning                                                                           |
| --------- | ------- | --------------------------------------------------------------------------------- |
| `--count` | `200`   | Number of contacts to generate (1 to 1,000,000)                                   |
| `--seed`  | `42`    | Faker seed. The same seed gives the same people, emails and tags                  |
| `--reset` | off     | Delete all contacts first. Without it, rows are added, and duplicates are skipped |

- **Generated with [@faker-js/faker](https://fakerjs.dev)**, mixing English, German, Spanish and
  French names, so roughly 1 in 4 names has an accent (José, Müller, Álvarez). That exercises
  accent-insensitive search and sort.
- **The data has deliberate variety:**
  - about 30% of contacts have no phone, and about 25% have no tags
  - timestamps are spread over the past year
  - about 60% of contacts look edited (`updatedAt` > `createdAt`, `version` 2–6)
  - three identical "Alex Morgan" and two identical "Sam Lee" contacts show the `_id`
    tie-breaker at work
- **Rows go through the same `buildContactDoc()` normalization as API writes** and through the
  collection validator, so seed data is never shaped differently from real data. Emails get a
  per-row suffix (`name.123@domain`) to guarantee uniqueness.
- **Inserts are batched** (`insertMany`, 1,000 per batch, `ordered: false`). 10,000 contacts take
  about 0.4s locally, so the script doubles as a realistic data set for checking query speed.
- **Demo user:** every run also creates (or resets the password of) the demo login from
  `SEED_USER_EMAIL` / `SEED_USER_PASSWORD`. `--reset` never deletes users.
- **Guards:** it refuses to run when `NODE_ENV=production` or when migrations are pending.
- **Determinism:** the same `--seed` repeats the people, but timestamps are relative to "now",
  so they shift between days. Tests pass a fixed `refDate`.

## Testing

```bash
npm run db:up        # MongoDB, for the API and e2e tests
npm test             # API integration + web unit/integration (≈ 10s)
npm run test:e2e     # Playwright: real stack in Chromium (≈ 20s)
```

Each layer tests what it's best placed to catch:

| Layer                      | Tool                                  | Tests | Runs against                                                        |
| -------------------------- | ------------------------------------- | ----- | ------------------------------------------------------------------- |
| API integration            | Vitest + `app.inject()`               | 122   | Real MongoDB (a throwaway database per test file)                   |
| Web unit + integration     | Vitest + Testing Library + MSW, jsdom | 49    | The whole app (real routes and pages) against an in-memory fake API |
| End-to-end + accessibility | Playwright + axe-core                 | 12    | API + MongoDB + the production UI build, in Chromium                |

### API integration (`api/test`)

The API tests use the real MongoDB from docker-compose. Each test file creates its own
`contacts_test_<random>` database, migrates it, and drops it afterwards, so tests are isolated
and can run in parallel. A real engine is used on purpose: uniqueness races, validator behaviour
and query plans are exactly what these tests check, and an in-memory fake wouldn't prove them.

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

### Web (`web/test`)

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

The tests were checked by breaking code on purpose: removing the double-submit guard, or sending
an unquoted If-Match, fails 5 tests.

### End-to-end (`e2e/`)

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

### Not covered yet

- **Cross-browser e2e.** Only Chromium runs today. Firefox and WebKit are one line each in
  `playwright.config.ts`, at the cost of longer runs.
- **Coverage reporting** (`@vitest/coverage-v8`), which belongs in CI.

## Load testing

[k6](https://k6.io) scripts in [`load/`](load/) run against **the production image**, limited to
the size of one Cloud Run instance (**1 vCPU, 512 MiB**), with its own `contacts_load` database.
That database is reset and seeded with **100,000 contacts** on every run (fixed seed, so runs are
comparable). Everything runs in Docker; nothing needs installing.

```bash
npm run load:smoke         # 1+1 users, 30s: quick sanity check
npm run load:test          # ramp to 40 browsing + 10 editing users, hold 3 min
npm run load:stress        # keep ramping to 200 + 50 users, to find where targets break
npm run load:soak          # 30 + 5 users for 30 min (SOAK_DURATION=…), to catch leaks or drift
npm run load:contention    # 30 users saving the same contact at once
npm run load:login         # 5 logins/s (-e RATE=… to find the ceiling)
npm run load:slow-queries  # MongoDB queries slower than 50 ms during the last run
npm run load:down          # stop the load stack
```

Each run writes a JSON summary to `load/results/` (gitignored). `LOAD_SEED_COUNT` changes the
data size. Rebuild the image after code changes:
`docker compose --profile load build load-app`.

### What runs

| Script          | Traffic                                                                                                                                                                                                                                                      | Checks                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `main.js`       | **Browse (~80%):** a list page (80% within the first 10 pages, 20% anywhere up to the last), a prefix search with real seeded names, then open a contact, with think time. **Edit (~20%):** create → update with `If-Match` → delete, leaving no data behind | status of every step                                                                                            |
| `contention.js` | Every user GETs and PUTs the same contact in a tight loop                                                                                                                                                                                                    | **Every successful save moves the version up by exactly 1** (no lost updates). Every losing race is a clean 412 |
| `login.js`      | A steady arrival rate of sign-ins (each runs a scrypt hash)                                                                                                                                                                                                  | p95 < 500 ms, and no requests dropped                                                                           |

- **Auth:** k6 signs in once in `setup()` and shares the session across all users. Otherwise
  the per-IP login limit would stop the test, since every request comes from one IP.
- **Login limit:** the load-test app raises that limit; the limiter itself is covered by the
  API tests.
- **Expected errors:** 409s and 412s are correct responses, so they aren't counted as failures,
  and neither is a 404 when opening a contact that an editing user just deleted.

**Targets** (k6 thresholds; the run fails if any is missed):

- unexpected errors < 1%; checks > 99%
- p95: list and search < 200 ms, contact detail < 100 ms, writes < 300 ms
- p99 across all requests < 500 ms

### Results (laptop, Docker Desktop, 100k contacts, app limited to 1 vCPU)

| Run                               | Result                                                                                                                             |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `load:test` (≈28 req/s, 50 users) | **All targets met.** 0% errors. p95: list 58 ms, search 41 ms, detail 8 ms, writes ≈6 ms. App peaked at 13% of its vCPU and 51 MiB |
| `load:contention`                 | ≈1,960 req/s on one contact: **2,492 saves, 27,056 clean 412s, every save exactly +1 version, 0 errors**                           |
| `load:login`                      | 5/s: p95 92 ms. 10/s: **over capacity**, throughput levels off at about 8/s and logins queue to about 4 s                          |

**Found and fixed by load testing**

- **The unfiltered list count was a full collection scan.** On every list request,
  `countDocuments({})` read all 100,000 documents to compute `total`; the profiler showed
  `COLLSCAN` at 150–310 ms. It's now `estimatedDocumentCount()` (O(1), from collection metadata)
  when there's no search. Same profile, before and after:

  |             | Before  | After      |
  | ----------- | ------- | ---------- |
  | MongoDB CPU | 156%    | **35%**    |
  | App CPU     | 35%     | **13%**    |
  | List median | 29.6 ms | **3.1 ms** |

**Known limits it measured** (from `load:slow-queries`)

- **Deep offset pages are the slowest requests:** `skip=97500` takes about 500 ms, because MongoDB
  walks the skipped index entries. They're rare in real use (the UI pages step by step), but
  they're the p99 tail. **Keyset pagination** would make every page O(page size), using the
  indexes that already exist.
- **Very broad search prefixes** (`ma`, `jo`) merge three index scans and sort the matches,
  taking up to about 400 ms on large result sets. Possible fixes: a minimum query length of 2–3
  characters, a capped count, or a search index.
- **Logins are CPU-bound by design.** scrypt costs about 100 ms of CPU each on 1 vCPU, so one
  instance tops out at about **8 logins/s**. That's plenty for this app (sessions last an hour),
  but it's a DoS lever, so the per-IP limiter matters. In production, Cloud Run autoscaling adds
  instances under CPU load, and Cloud Armor rate limits at the edge would protect it further. Don't
  lower the scrypt cost to buy throughput.

### Running against staging

Laptop numbers are only indicative (the app, MongoDB and k6 share one machine). They're good for
before/after comparisons and for catching regressions like the count scan above. Real capacity
numbers come from a deployed staging service, with k6 on another machine:

```bash
docker run --rm -v ./load:/load -w /load \
  -e BASE_URL=https://contacts-staging-xxxx.a.run.app \
  -e LOAD_USER_EMAIL=… -e LOAD_USER_PASSWORD=… \
  grafana/k6:1.4.0 run -e PROFILE=load main.js
```

Cap Cloud Run's `--max-instances` first (the test then also measures autoscaling), use a
dedicated staging database and login, and never point it at production.

## Deployment

### Production image

The [`Dockerfile`](Dockerfile) builds one image that runs the API **and serves the built UI**.

- **Multi-stage build.** Dependencies are installed and code is compiled in throwaway stages.
  The runtime stage gets only the compiled JS, production `node_modules` (about 54 MB), and
  `web/dist`. npm and yarn are removed.
- **Non-root:** the app runs as the `node` user.
- **Healthcheck:** a `HEALTHCHECK` on `/api/health`.
- **Graceful shutdown:** Node handles SIGTERM itself (see [Process lifecycle](#process-lifecycle)).
- **Caching:** `index.html` is `no-cache`, and hashed `/assets/*` are
  `max-age=31536000, immutable`.
- **Client-side routes** (`/contacts/123/edit`) get the app shell. Unknown `/api/*` paths still
  get the JSON 404.
- **Migrations use the same image,** run as a separate release step:
  `node api/dist/migrate.js`.

```bash
# Whole stack locally (MongoDB, then migrate, then app), on http://localhost:8080
JWT_SECRET=$(openssl rand -base64 48) docker compose --profile app up --build
```

`npm run db:up` still starts only MongoDB; the `app` and `migrate` services sit behind the
`app` profile.

_A bug the smoke test caught:_ the API needs `ajv@8`, but the root hoists ESLint's `ajv@6`, so
npm puts `ajv@8` in `api/node_modules`. The first image copied only the root `node_modules`, and
crashed on startup. The image now copies the workspace-level folders as well, and CI's Docker
job would catch a regression.

### CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml))

| Job      | What it runs                                                                                                                                                                                                                   |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `checks` | lint, Prettier, typecheck, OpenAPI drift check (`npm run openapi -- --check`)                                                                                                                                                  |
| `test`   | API + web tests, with a MongoDB 7 service container                                                                                                                                                                            |
| `e2e`    | Playwright and axe against the real stack. The report is uploaded on failure                                                                                                                                                   |
| `docker` | builds the image (with BuildKit layer cache), runs the migration job and then the app as a deploy would, and checks readiness, the UI shell, an SPA deep link, 401 on the API, the CSP header, and that the container stays up |

Jobs run in parallel, and a newer push cancels an older run on the same branch. The workflow
hasn't run on GitHub yet, because this repository has no remote. Each step was run locally,
including the Docker smoke-test commands against the local image.

When CI passes on `main`, [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) deploys
to Google Cloud. See below.

### Deploying to Google Cloud

Production runs the image above as **one Cloud Run service**: the API serves the UI, on one
origin. Secrets come from **Secret Manager**, and the database is an external MongoDB reached
by URL.

```
 browser ─HTTPS─▶ Cloud Run service "contacts"          (this image, 0–10 instances, autoscaled)
                    │  env from Secret Manager: MONGO_URL, JWT_SECRET
                    │  JSON logs → Cloud Logging
                    └─(optional VPC egress + Cloud NAT static IP)─▶ production MongoDB (by URL)

 GitHub Actions ─OIDC─▶ Artifact Registry ─▶ Cloud Run Job "contacts-migrate" ─▶ new service revision
```

#### How a deploy works ([`deploy.yml`](.github/workflows/deploy.yml))

1. **Trigger:** CI passes on `main`, or someone runs the workflow by hand. It uses a `production`
   GitHub environment, so required reviewers can be added, and it never runs two deploys at
   once.
2. **Auth:** Workload Identity Federation, so **no service-account key is stored in GitHub**.
3. **Build:** the image is built and pushed to Artifact Registry, tagged with the commit SHA.
4. **Migrate:** `node api/dist/migrate.js` runs as a Cloud Run Job from the same image, with
   the same secrets. **A failed migration stops the deploy** before any traffic moves.
5. **Deploy:** `gcloud run deploy` creates a new revision.
   - Secrets are mounted as env vars: `--set-secrets MONGO_URL=…:latest,JWT_SECRET=…:latest`.
   - Plain settings: `NODE_ENV=production`, `MONGO_DB_NAME`, `TRUST_PROXY=1`.
   - **Startup probe** on `/api/health/ready`, so a revision that can't reach MongoDB never gets
     traffic, and the previous revision keeps serving.
   - **Liveness probe** on `/api/health`.
6. **Smoke test** against the live URL: readiness, the UI shell, and 401 on the API.

#### One-time setup

**The quick way:** two scripts in Cloud Shell do everything below and print the GitHub variable
values. They're safe to re-run, and they never print passwords.

```bash
git clone https://github.com/trevorjr31/contact-manager.git && cd contact-manager
PROJECT_ID=your-project-id bash deploy/gcp-setup.sh      # APIs, registry, JWT secret, IAM, Workload Identity Federation
PROJECT_ID=your-project-id bash deploy/gcp-mongo-vm.sh   # MongoDB VM, backups, Mongo URL secret
```

The manual commands, to see or adapt what the scripts do. Replace `PROJECT`, `REGION` (e.g.
`us-central1`) and `OWNER/REPO`:

```bash
gcloud config set project PROJECT
gcloud services enable run.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com iamcredentials.googleapis.com

# Image registry
gcloud artifacts repositories create contacts --repository-format=docker --location=REGION
# Delete old images automatically (policy: deploy/artifact-registry-cleanup.json).
# --dry-run first: Artifact Registry logs what it WOULD delete, without deleting anything.
gcloud artifacts repositories set-cleanup-policies contacts --location=REGION \
  --policy=deploy/artifact-registry-cleanup.json --dry-run
gcloud artifacts repositories set-cleanup-policies contacts --location=REGION \
  --policy=deploy/artifact-registry-cleanup.json --no-dry-run

# Secrets. Paste the production Mongo URL; generate a fresh JWT secret.
printf '%s' 'mongodb+srv://USER:PASS@HOST/?retryWrites=true' | \
  gcloud secrets create contacts-mongo-url --data-file=-
openssl rand -base64 48 | tr -d '\n' | gcloud secrets create contacts-jwt-secret --data-file=-

# Runtime identity: can read only these two secrets
gcloud iam service-accounts create contacts-run
for s in contacts-mongo-url contacts-jwt-secret; do
  gcloud secrets add-iam-policy-binding $s \
    --member=serviceAccount:contacts-run@PROJECT.iam.gserviceaccount.com \
    --role=roles/secretmanager.secretAccessor
done

# Deploy identity, used by GitHub Actions
gcloud iam service-accounts create contacts-deploy
for r in roles/run.admin roles/artifactregistry.writer; do
  gcloud projects add-iam-policy-binding PROJECT \
    --member=serviceAccount:contacts-deploy@PROJECT.iam.gserviceaccount.com --role=$r
done
gcloud iam service-accounts add-iam-policy-binding contacts-run@PROJECT.iam.gserviceaccount.com \
  --member=serviceAccount:contacts-deploy@PROJECT.iam.gserviceaccount.com \
  --role=roles/iam.serviceAccountUser

# Workload Identity Federation: only this repository can act as the deploy identity
gcloud iam workload-identity-pools create github --location=global
gcloud iam workload-identity-pools providers create-oidc github \
  --location=global --workload-identity-pool=github \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping=google.subject=assertion.sub,attribute.repository=assertion.repository \
  --attribute-condition="assertion.repository=='OWNER/REPO'"
gcloud iam service-accounts add-iam-policy-binding contacts-deploy@PROJECT.iam.gserviceaccount.com \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/OWNER/REPO"
```

**Image cleanup.** Every deploy pushes a new image, and Artifact Registry keeps them all
unless told otherwise. The free storage allowance is about 0.5 GB. The policy in
[`deploy/artifact-registry-cleanup.json`](deploy/artifact-registry-cleanup.json):

| Rule                        | Effect                                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| `keep-10-most-recent`       | **Always keeps the 10 newest images**, whatever their age. Keep rules beat delete rules. |
| `delete-untagged`           | Deletes untagged images (left behind by re-pushed tags) after 1 day                      |
| `delete-older-than-14-days` | Deletes anything else older than 14 days                                                 |

- **Rollback:** the 10 newest images include the one currently serving, plus 9 earlier
  revisions to roll back to in Cloud Run. A revision whose image has been deleted can't start
  again, so roll back only within those 10.
- **Storage in practice:** layers are shared between images, because the Node base image and
  dependencies rarely change. Ten images take far less than 10× one image's size.
- **When it runs:** Artifact Registry applies the policy about once a day, so deletions aren't
  immediate.
- **Changing it:** edit the JSON and re-run the `set-cleanup-policies` command. It's applied
  once by an admin rather than by the deploy workflow, so the deploy identity keeps only the
  `artifactregistry.writer` role.

Then set these **GitHub repository variables**. None of them are secret.

| Variable                                                                                                             | Value                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `GCP_PROJECT_ID`, `GCP_REGION`                                                                                       | your project and region                                                                                                |
| `GCP_WIF_PROVIDER`                                                                                                   | `projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/github`                               |
| `GCP_DEPLOY_SA`                                                                                                      | `contacts-deploy@PROJECT.iam.gserviceaccount.com`                                                                      |
| `GCP_RUNTIME_SA`                                                                                                     | `contacts-run@PROJECT.iam.gserviceaccount.com`                                                                         |
| `MONGO_DB_NAME`                                                                                                      | the production database name (default `contacts`)                                                                      |
| optional: `CLOUD_RUN_SERVICE`, `CLOUD_RUN_MIGRATE_JOB`, `GCP_ARTIFACT_REPO`, `MONGO_URL_SECRET`, `JWT_SECRET_SECRET` | override the default names used above                                                                                  |
| optional: `CLOUD_RUN_MIN_INSTANCES` / `CLOUD_RUN_MAX_INSTANCES`                                                      | default 0 / 10. Set the minimum to 1 to avoid cold starts                                                              |
| optional: `CLOUD_RUN_VPC_NETWORK` + `CLOUD_RUN_VPC_SUBNET`                                                           | Direct VPC egress, e.g. to reach the MongoDB VM on its private IP (see [Self-hosted MongoDB](#self-hosted-mongodb-vm)) |
| optional: `CLOUD_RUN_VPC_EGRESS`                                                                                     | `private-ranges-only` (default; no Cloud NAT needed) or `all-traffic` (needs Cloud NAT)                                |

#### How the app fits Cloud Run

| Concern         | How it's handled                                                                                                                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Port            | Deployed with `--port 3000`, matching the image. Cloud Run sets `PORT`, which the app reads.                                                                                                                                               |
| Secrets         | `MONGO_URL` and `JWT_SECRET` come only from Secret Manager, as env vars. They aren't in the image, the repo or GitHub. The app never logs the Mongo URL, and refuses to start without a ≥32-character JWT secret or a database name.       |
| Database name   | Hosted Mongo URLs often have no `/dbname`. `MONGO_DB_NAME` supplies it, and startup fails if it's missing rather than writing to `test`.                                                                                                   |
| Client IP       | `TRUST_PROXY=1`. Google's front end appends the real client IP to `X-Forwarded-For`, so the login rate limit sees users, not Google. Use `2` if you put an external HTTPS load balancer in front.                                          |
| TLS and cookies | Cloud Run serves HTTPS. `COOKIE_SECURE` defaults to true in production, and HSTS is on.                                                                                                                                                    |
| Shutdown        | Cloud Run sends SIGTERM and allows 10s. The app stops taking requests and drains within that window.                                                                                                                                       |
| Logs            | JSON on stdout with `severity` and `message`, so Cloud Logging shows levels and summaries natively. Filter by `jsonPayload.correlationId`.                                                                                                 |
| Scaling         | The app is stateless (JWT sessions), so Cloud Run can scale it freely. `--concurrency 80`, 1 vCPU, 512 MiB.                                                                                                                                |
| Rate limiting   | The login limit is in memory per instance, so with N instances the effective limit is up to N×. For a strict global limit, put Cloud Armor rate limiting on an external HTTPS load balancer, or back the limiter with Memorystore (Redis). |
| Secret rotation | `:latest` is read when an instance starts. After adding a new secret version, redeploy (or run the workflow) to pick it up. Rotating `JWT_SECRET` signs everyone out, by design.                                                           |
| Custom domain   | Cloud Run domain mapping, or an external HTTPS load balancer (needed anyway for Cloud Armor).                                                                                                                                              |

#### Reaching MongoDB

- **Public endpoint with TLS** (e.g. a hosted cluster): Cloud Run's egress IPs aren't fixed, so
  an IP allowlist would need `0.0.0.0/0`. Prefer a static egress IP: set
  `CLOUD_RUN_VPC_NETWORK`/`CLOUD_RUN_VPC_SUBNET` (Direct VPC egress) and add Cloud NAT with a
  reserved IP. Then allowlist only that IP.
- **Private networking** (VPC peering or Private Service Connect): the same VPC variables, with
  no public exposure at all.
- **Self-hosted on a VM in the same region:** private IP plus `private-ranges-only` egress.
  Free, and never exposed to the internet. See below.
- **The app's Mongo user** needs `readWrite` plus `dbAdmin` on the contacts database only.
  `dbAdmin` is there because migrations create indexes and update collection validators
  (`collMod`), which `readWrite` alone doesn't allow. It has no access to other databases, and
  no user or server administration. This was checked by re-running both migrations against
  existing collections as that user.

#### Self-hosted MongoDB (VM)

This is the cheapest setup: MongoDB in Docker on a **free-tier e2-micro** (1 GB RAM, 30 GB disk),
in the same region as Cloud Run (`us-central1`, `us-west1` or `us-east1` for the free tier).
[`deploy/mongo/`](deploy/mongo/) holds everything that runs on the VM:

| File                  | Purpose                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker-compose.yml`  | `mongo:7.0` with auth on, a restart policy and healthcheck, a 640 MB memory cap and rotated logs. **Published on the VM's private IP only** |
| `mongod.conf`         | WiredTiger cache **256 MB** (about 400–500k contacts fully in memory), authorization on, slow-op logging at 100 ms                          |
| `init/01-app-user.sh` | First start only: creates `contacts_app` with `readWrite` + `dbAdmin` on `contacts`, nothing else                                           |
| `backup.sh`           | `mongodump` (gzip archive) → Cloud Storage, keeping the newest N local copies. Meant for nightly cron                                       |
| `.env.example`        | Root and app passwords, the private IP, and the backup bucket. The real `.env` lives only on the VM                                         |

**1. Create the VM** (Debian 12, standard disk, tagged `mongo`, with a service account that can
write backups):

```bash
gcloud iam service-accounts create mongo-vm
gcloud compute instances create mongo --zone=us-central1-a --machine-type=e2-micro \
  --image-family=debian-12 --image-project=debian-cloud \
  --boot-disk-size=30GB --boot-disk-type=pd-standard --tags=mongo \
  --service-account=mongo-vm@PROJECT.iam.gserviceaccount.com --scopes=cloud-platform
gcloud compute instances describe mongo --zone=us-central1-a \
  --format='value(networkInterfaces[0].networkIP)'   # the private IP, e.g. 10.128.0.5
```

The VM keeps an external IP so it can install packages and pull images. Google may bill a small
amount for external IPv4 addresses. Removing it would need Cloud NAT, which costs more.

**2. Firewall.** The `default` network already allows all traffic _within_ the VPC
(`default-allow-internal`), so Cloud Run's Direct VPC egress can reach port 27017. **Make sure no
rule opens 27017 to `0.0.0.0/0`.** Then close what the default network leaves open to the internet.
Bots start probing a new VM's SSH within minutes.

```bash
gcloud services enable iap.googleapis.com
gcloud compute firewall-rules delete default-allow-rdp          # Windows remote desktop: not needed
gcloud compute firewall-rules update default-allow-ssh --source-ranges=35.235.240.0/20
```

SSH is then reachable only through **Identity-Aware Proxy** (`gcloud compute ssh --tunnel-through-iap`),
authenticated with your Google account and IAM. Port 22 is closed to everyone else, which was
checked from outside. For a custom VPC, add only:

```bash
gcloud compute firewall-rules create allow-mongo-from-run --network=default \
  --allow=tcp:27017 --source-ranges=10.128.0.0/20 --target-tags=mongo
```

**3. On the VM** (`gcloud compute ssh mongo --zone=us-central1-a --tunnel-through-iap`):

- Install Docker Engine and the Compose plugin from
  [Docker's Debian instructions](https://docs.docker.com/engine/install/debian/).
- Add a 1 GB swap file, so a memory spike slows MongoDB down instead of the OS killing it:
  `sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile`
  (add it to `/etc/fstab` to keep it after reboots).
- Copy the bundle (`gcloud compute scp --recurse deploy/mongo mongo:~ --zone=us-central1-a --tunnel-through-iap`),
  then:

```bash
sudo mv ~/mongo /opt/mongo && cd /opt/mongo
cp .env.example .env && chmod 600 .env
# Edit .env: generate both passwords with `openssl rand -base64 32 | tr -d '/+='` (URL-safe),
# set MONGO_BIND_IP to the private IP, and BACKUP_BUCKET to your bucket.
sudo docker compose up -d
sudo docker compose logs mongo | grep "created app user"
```

**4. Point the app at it.** Store the connection string in Secret Manager. The app adds
`MONGO_DB_NAME` and never logs the URL:

```bash
printf '%s' 'mongodb://contacts_app:APP_PASSWORD@10.128.0.5:27017/contacts?authSource=contacts' | \
  gcloud secrets versions add contacts-mongo-url --data-file=-
```

Then set these repository variables:

- `CLOUD_RUN_VPC_NETWORK=default` and `CLOUD_RUN_VPC_SUBNET=default`. Egress stays at the
  default `private-ranges-only`.
- `MONGO_DB_NAME=contacts`.
- `CLOUD_RUN_MAX_INSTANCES=1`. An e2-micro can't feed more instances, and one instance keeps
  the in-memory login limit exact.

Deploy: the migrate job and the startup probe confirm the connection before any traffic moves.

**5. Backups.**

```bash
gcloud storage buckets create gs://PROJECT-mongo-backups --location=us-central1
gcloud storage buckets add-iam-policy-binding gs://PROJECT-mongo-backups \
  --member=serviceAccount:mongo-vm@PROJECT.iam.gserviceaccount.com --role=roles/storage.objectCreator
# Delete backups after 30 days:
echo '{"rule":[{"action":{"type":"Delete"},"condition":{"age":30}}]}' > lifecycle.json
gcloud storage buckets update gs://PROJECT-mongo-backups --lifecycle-file=lifecycle.json
# On the VM, nightly at 03:15 UTC:
echo '15 3 * * * root /opt/mongo/backup.sh >> /var/log/mongo-backup.log 2>&1' | sudo tee /etc/cron.d/mongo-backup
```

**Restore** (test this once, so you know it works):

```bash
cd /opt/mongo && set -a && . ./.env && set +a
sudo gcloud storage cp gs://PROJECT-mongo-backups/mongo/contacts-STAMP.archive.gz backups/
sudo docker compose exec -T mongo mongorestore -u "$MONGO_ROOT_USERNAME" -p "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin \
  --archive=/backups/contacts-STAMP.archive.gz --gzip --drop --nsInclude='contacts.*'
```

**Connecting with MongoDB Compass (or mongosh).** MongoDB has no public port, so connect
through an SSH tunnel. Nothing new is opened in the firewall:

```bash
# Terminal 1: keep this running. Local port 27019 forwards to MongoDB on the VM's private IP.
gcloud compute ssh mongo --zone=us-central1-a --tunnel-through-iap -- -N -L 127.0.0.1:27019:10.128.0.2:27017

# Terminal 2: the root password, from Secret Manager
gcloud secrets versions access latest --secret=contacts-mongo-root-password
```

Then in Compass, connect to
`mongodb://root:PASSWORD@localhost:27019/?authSource=admin&directConnection=true`.

- **Port:** 27019, so it doesn't clash with the local dev MongoDB on 27017.
- **`10.128.0.2`** is the VM's private IP (`MONGO_BIND_IP` in `/opt/mongo/.env`).
- **Compass's built-in SSH option doesn't work here**, by design. Port 22 is closed to the internet,
  and SSH only goes through Identity-Aware Proxy, which Compass can't do. Use the `gcloud` tunnel
  above and a plain Compass connection to `localhost:27019` (Proxy/SSH: None).
- **Root can change or delete production data.** For browsing only, create a read-only user once
  (interactively, so the password is typed at a prompt, not stored in shell history), and connect
  as that user with `authSource=contacts` instead:

  ```bash
  gcloud compute ssh mongo --zone=us-central1-a --tunnel-through-iap
  # on the VM:
  cd /opt/mongo && sudo bash
  set -a; . ./.env; set +a
  docker compose exec mongo mongosh -u "$MONGO_ROOT_USERNAME" -p "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin contacts
  # in mongosh:
  db.createUser({ user: 'compass_ro', pwd: passwordPrompt(), roles: [{ role: 'read', db: 'contacts' }] })
  ```

**Upkeep:**

- Install `unattended-upgrades` for OS security patches.
- For MongoDB patch releases, take a backup, then `docker compose pull && docker compose up -d`.
- Watch disk use (`df -h`) and the backup log.
- If MongoDB goes down, Cloud Run's readiness probe takes the app out of rotation, and the
  migrate job fails loudly on the next deploy.

**Limits:**

- **One node, so no failover:** the VM is a single point of failure.
- **Capacity:** sustained throughput is a few requests per second on the e2-micro's shared CPU.
- **Moving off it** is a `mongodump`/`mongorestore` plus a new secret version: to an e2-small
  (2 GB, about $12 a month), a 3-node replica set, or Atlas. The app only knows `MONGO_URL` and
  `MONGO_DB_NAME`.

**Checked locally**, by running the bundle in Docker with throwaway passwords:

- the app user is created on first start
- reads without logging in are rejected, and the app user can't touch `admin`
- migrations (including the `collMod` path) and a 500-contact seed run as the app user
- `backup.sh` produces an archive
- the production image connects as the app user, reports ready, and never logs the password

The GCP steps above (VM, firewall, Direct VPC egress) haven't been run here.

#### Security checklist (production)

What was locked down, and checked against the live project, before the first deploy:

| Area               | State                                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MongoDB network    | Listens only on the VM's private IP. Port 27017 is **unreachable from the internet** (tested from outside); reachable only inside the VPC                                                   |
| MongoDB auth       | Authorization on. The app uses `contacts_app` (readWrite + dbAdmin on `contacts` only). Root is used only by you, through the tunnel                                                        |
| SSH to the VM      | **Only through Identity-Aware Proxy** (Google login + IAM). Port 22 is closed to the internet (tested), with key-only auth and root login disabled. The RDP rule is deleted                 |
| VM                 | Automatic security updates on, swap, restart policy `unless-stopped`, `.env` mode 600 owned by root                                                                                         |
| Secrets            | Only in Secret Manager. The runtime account can read just the JWT secret and the Mongo URL. The root password is readable only by project owners. None are in the image, the repo or GitHub |
| GitHub → GCP       | Workload Identity Federation, no stored keys. **Only jobs in the `production` environment on `main` of this repo** can get credentials, so pull requests, branches and forks can't          |
| Deploy permissions | `run.admin`, `artifactregistry.writer`, `compute.networkUser`, and acting as the runtime account. Nothing else                                                                              |
| Backups            | Bucket with uniform access and **public access prevention enforced**. The VM can write and read but not delete; a 30-day lifecycle rule cleans up                                           |
| Images             | Private Artifact Registry, with a cleanup policy (keep the 10 newest)                                                                                                                       |
| App                | Strict CSP and HSTS, Secure + SameSite=Strict httpOnly cookie, docs off, login rate limit exact with `CLOUD_RUN_MAX_INSTANCES=1`, no default accounts (`user:create`)                       |

Worth adding later: required reviewers on the GitHub `production` environment (a manual approval
before each deploy), and Cloud Armor rate limits if the app grows.

#### Not verified

`gcloud` isn't installed here and there's no GCP project, so **`deploy.yml` hasn't run**. The
YAML is validated, the image and migrate-then-run order are smoke-tested locally, and the
probe and secret flags follow current `gcloud run` syntax. The first real run is where to
confirm them.

## Design decisions and trade-offs

- **Monorepo with a `shared` package.** The UI and API share contract types and, from step 3, the
  same validation schemas. Client-side validation then matches the server's rules, while the API
  stays the source of truth.
- **`shared` is built to `dist`, not imported as raw TypeScript.** Each package is built the way
  it would be published, at the cost of one build step before dev. The root scripts run that step.
- **`buildApp()` is separate from `server.ts`.** Tests drive the app in-process with `inject()`,
  with no open port and no shared global state. A test can also pass in an existing Mongo
  connection.
- **Configuration comes only from the environment and is checked at startup.** A bad config stops
  the process right away instead of causing a confusing error at runtime.
- **The UI and API share one origin everywhere.** In dev, Vite proxies `/api`. In production,
  the API serves the built UI. There's no CORS anywhere, and the SameSite=Strict cookie and the
  CSRF reasoning hold in both. The trade-off: UI and API deploy together. A CDN could serve the
  hashed assets later without changing that.
- **Strict compiler settings** (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) catch
  more bugs, at the cost of some extra annotation.
- **The official driver, not Mongoose.** Queries, indexes and atomic writes stay explicit and
  visible. Validation lives in the API's JSON Schemas (step 3), not in an ODM layer as well.
- **Contract-first with TypeBox in `shared`.** One schema produces Fastify validation, response
  serialization (which also stops server-only fields from leaking), TypeScript types, the
  upcoming OpenAPI document, and the UI's validation. The alternative was Zod. It's popular, but
  it needs a converter to produce JSON Schema for Fastify and OpenAPI. TypeBox _is_ JSON Schema.
- **Two Ajv instances.** Query strings and path params are coerced (`"2"` → `2`), but JSON
  bodies are not: `"tags": "vip"` is a 422, not a silent `["vip"]`. Unknown fields are rejected
  instead of stripped (Fastify strips them by default).
- **`PUT` is a full replacement, and there's no `PATCH`.** The UI always edits the whole form,
  and replacement keeps the semantics obvious: an omitted `phone` means "no phone". PATCH
  (merge-patch) would be the next addition for partial-update clients.
- **The repository returns domain errors, not HTTP errors.** The HTTP layer (step 3) decides
  status codes, and the data layer can be tested without HTTP.
- **Offset pagination**, because the brief specifies `page`/`pageSize`. Deep pages cost
  `O(skip)`. At scale I'd switch to keyset (cursor) pagination on the same indexes.
- **The OpenAPI spec is committed, not just served.** Contract changes show up as a diff in code
  review, clients can generate SDKs without running the server, and a test fails if code and
  spec disagree. Docs are off by default in production, so the API surface isn't advertised;
  `API_DOCS_ENABLED=true` turns them on.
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
  Query. Acceptable for an internal tool. Route-level code splitting is an easy next step.
- **Stateless JWT sessions, not server-side sessions.** No session store to run, and every API
  instance can verify a request on its own. The cost is that a token can't be revoked before it
  expires: logout clears the browser's cookie, but a copied token keeps working until `exp`
  (1 hour by default). Fixes, if needed: shorter access tokens plus a refresh token, or a
  per-user `tokenVersion` checked on each request (one indexed read).
- **No refresh tokens.** When the session expires, the user signs in again. The UI will catch the
  401 and send them to the login page, keeping the page they were on.
- **scrypt at N=2^15 (32 MiB, about 50ms).** OWASP's minimum is N=2^17 (128 MiB). I chose a
  lower memory cost so a burst of logins can't exhaust a small container. Raising it is a
  config change, because the parameters are stored with each hash. With a native build
  available, argon2id would be the first choice.
- **The rate limit is in memory, per instance.** That's fine for one instance. With more, the
  counter needs a shared store (`@fastify/rate-limit` supports Redis, e.g. Memorystore), or the
  limit should move to the edge (Cloud Armor).
- **UUID v4 ids.** Random UUIDs spread inserts across the `_id` index instead of appending at one
  end. That doesn't matter at this scale. UUID v7 would keep insert order if it ever did.

## Progress

- [x] **1. Scaffold:** workspaces, strict TypeScript, ESLint/Prettier, Fastify and React shells,
      local MongoDB via Docker, a health check, graceful shutdown, one API smoke test
- [x] **2. Data layer:** Mongo connection plugin, idempotent migration runner with a startup
      guard, collection validator, indexes, repository with race-safe unique email and versioned
      update/delete, plus a deterministic faker seed script
- [x] **3. API core:** CRUD routes, TypeBox contract shared with the UI, strict validation,
      structured errors with correlation IDs, pagination/search/sort parameters
- [x] **4. Optimistic concurrency over HTTP:** `ETag`, `If-Match` required on PUT (428/412).
      Done together with step 3, since the repository already supported versions
- [x] **Auth:** seeded users, scrypt passwords, JWT in an httpOnly SameSite=Strict cookie,
      login/logout/me, rate-limited login, every contacts route protected
- [x] **5. OpenAPI contract and operability:** generated OpenAPI 3.1 (committed, with a drift
      test), Swagger UI, liveness and readiness probes, structured access logs with redaction,
      hardened shutdown and crash handling
- [x] **6. Web UI:** login, list (URL-state search, sort, pagination), detail, create, edit with
      conflict resolution, confirmed delete, every required state, accessible and responsive
- [x] **7. Test suite:** 49 web tests (whole-app integration through an MSW fake API) and 12
      Playwright e2e tests (full journey, two-user conflict, axe in both themes), on top of the
      122 API integration tests
- [x] **Load testing:** k6 against the production image at Cloud Run size with 100k contacts
      (mix, stress, soak, contention, login). It found and fixed a full-scan count (MongoDB CPU
      156% → 35%)
- [x] **Production on GCP:** Cloud Run deploy workflow (Workload Identity Federation, Artifact
      Registry, migrate job, secrets from Secret Manager, probes, smoke test), `MONGO_DB_NAME`
      with a fail-fast check, Cloud Logging format, setup guide
- [x] **8. Delivery:** a multi-stage, non-root production image (API serves the UI; strict CSP and
      security headers), Compose profile with a migrate-then-run order, a GitHub Actions
      pipeline (checks, tests, e2e, Docker smoke test), and a cloud reference design

## What I'd do next

These were left out on purpose, to stay within the time box. They're listed in roughly the
order I'd tackle them.

1. **Infrastructure as code** (Terraform) for the one-time GCP setup above: APIs, Artifact
   Registry, secrets, service accounts, Workload Identity Federation, Cloud NAT. Then the
   environment can be rebuilt and reviewed like code. Plus a staging service that deploys before
   production.
2. **Metrics and tracing with OpenTelemetry** (HTTP and MongoDB auto-instrumentation), with
   dashboards and alerts on 5xx rate, latency and readiness.
3. **Session revocation:** a per-user `tokenVersion` checked on each request, or short access
   tokens plus refresh tokens. Today a copied token stays valid until it expires (1 hour).
4. **A global rate limit:** Cloud Armor on an HTTPS load balancer, or a Memorystore-backed
   store, plus a general per-user API limit, not just on login.
5. **Roles and permissions**, if the product needs them (e.g. read-only users). The UI already
   handles 401; adding 403 would follow the same pattern.
6. **Wider testing:** Firefox and WebKit in Playwright, coverage reporting in CI, and the k6
   smoke run in CI plus a scheduled load run against staging.
7. **Keyset (cursor) pagination.** Load testing showed deep offset pages are the p99 tail
   (about 500 ms at skip 97,500 of 100k). The indexes already support it.
8. **Smaller fixes:**
   - code-split the UI by route
   - remove the one harmless 404 refetch after a delete
   - add `PATCH` for clients that want partial updates

## Known gaps

- Sessions can't be revoked server-side before they expire.
- No metrics or tracing (see above).
- The login rate limit is per instance, in memory.
- The CI workflow is written and its steps were run locally, but it hasn't run on GitHub (there's
  no remote). The deploy workflow hasn't run either (no GCP project here). See
  [Not verified](#not-verified).
- `npm test` needs MongoDB running (`npm run db:up`). CI provides it as a service container.
- After a successful delete, the detail query refetches once (a harmless 404) before the page
  navigates away.
