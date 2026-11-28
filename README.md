# Contacts Manager

A small, production-minded contacts manager built as a take-home assessment. It has a React UI, a
Fastify REST API and MongoDB storage, all written in TypeScript.

> **Status:** steps 1–2 of 8 (scaffold, data layer) are done. See [Progress](#progress) for what
> is built so far and what comes next.

## Tech stack

| Layer    | Choice                                   | Why                                                                                                                                |
| -------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Language | TypeScript (strict) everywhere           | The API, UI and shared contract use one type system, so client and server can't drift apart.                                       |
| API      | Fastify 5                                | Validates and serializes with JSON Schema, which also produces the OpenAPI spec. Fast, and has structured logging (pino) built in. |
| UI       | React 19 + Vite                          | Familiar and well supported. Vite gives quick dev feedback and proxies `/api` to the API.                                          |
| Database | MongoDB 7 (official `mongodb` driver)    | See [Why MongoDB](#why-mongodb).                                                                                                   |
| Tooling  | npm workspaces, ESLint, Prettier, Vitest | Uses only what npm provides, with no extra monorepo tool to learn.                                                                 |

## Repository layout

```
.
├── shared/                 # @contacts/shared: API contract types, sort-field constants
├── api/                    # @contacts/api: Fastify server
│   ├── src/
│   │   ├── app.ts          # buildApp(): builds the app without listening (used by tests)
│   │   ├── config.ts       # env-based config, validated at startup
│   │   ├── server.ts       # entry point: refuses to start with pending migrations, graceful shutdown
│   │   ├── migrate.ts      # migration CLI (npm run db:migrate)
│   │   ├── db/
│   │   │   ├── mongo.ts    # connect + ping
│   │   │   ├── plugin.ts   # puts the connection on app.mongo, closes it on shutdown
│   │   │   └── migrations/ # runner + numbered, idempotent migrations
│   │   └── contacts/
│   │       ├── contact.model.ts       # storage document, domain type, normalization
│   │       ├── contacts.repository.ts # all contact queries and writes
│   │       └── errors.ts              # DuplicateEmail / NotFound / VersionConflict
│   ├── scripts/            # dev-only tooling, not in the production build
│   │   ├── seed.ts         # seed CLI (npm run db:seed)
│   │   └── seed-data.ts    # deterministic fake-contact generator (faker)
│   └── test/               # Vitest integration tests against real MongoDB
├── web/                    # @contacts/web: React SPA (Vite)
├── docker-compose.yml      # local MongoDB 7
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
cp api/.env.example api/.env   # optional; the defaults match docker-compose
npm run db:up                  # start MongoDB in Docker
npm run db:migrate             # create collection + indexes (dev also does this on start)
npm run db:seed -- --reset     # optional: 200 fake contacts
npm run dev                    # build shared, migrate, then shared (watch) + API :3000 + UI :5173
```

Open http://localhost:5173. The placeholder page shows whether it can reach the API.

### Scripts (run from the repo root)

| Script                 | What it does                                                                 |
| ---------------------- | ---------------------------------------------------------------------------- |
| `npm run dev`          | Builds `shared`, runs migrations, then runs all three packages in watch mode |
| `npm run build`        | Production build of every package                                            |
| `npm run typecheck`    | `tsc --noEmit` in every package                                              |
| `npm run lint`         | ESLint across the repo                                                       |
| `npm run format`       | Prettier write (`format:check` for CI)                                       |
| `npm test`             | Runs every package's tests (needs MongoDB running, see [Testing](#testing))  |
| `npm run db:up / down` | Start or stop the local MongoDB container                                    |
| `npm run db:migrate`   | Apply pending migrations to `MONGO_URL`                                      |
| `npm run db:seed`      | Insert fake contacts. See [Seed data](#seed-data)                            |

### Configuration

The API reads only environment variables, and an invalid value stops it at startup.

| Variable         | Default                              | Notes                                                         |
| ---------------- | ------------------------------------ | ------------------------------------------------------------- |
| `NODE_ENV`       | `development`                        | `development` \| `test` \| `production`                       |
| `HOST`           | `0.0.0.0`                            |                                                               |
| `PORT`           | `3000`                               |                                                               |
| `LOG_LEVEL`      | `info`                               | pino levels, or `silent`                                      |
| `MONGO_URL`      | `mongodb://localhost:27017/contacts` | The database name comes from the URL path                     |
| `MONGO_TEST_URL` | `mongodb://localhost:27017`          | Tests only. Each test file creates and drops its own database |

## API

Every route is under `/api`. Implemented so far:

| Method | Path          | Response                            |
| ------ | ------------- | ----------------------------------- |
| GET    | `/api/health` | `200 { "status": "ok" }` (liveness) |

Every error response will use the same shape, defined in `shared/src/errors.ts`:

```json
{ "code": "VALIDATION_FAILED", "message": "…", "details": {}, "correlationId": "…" }
```

The data layer behind the CRUD routes is done (step 2). The HTTP routes, input validation,
`ETag`/`If-Match` handling and the OpenAPI spec come in steps 3–5.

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

| Operation | Atomic unit                                              | Race behaviour                                                                                                                                                       |
| --------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create    | one `insertOne`                                          | Two inserts with the same email: the unique index rejects one (E11000), which becomes `DuplicateEmailError`. Tested with 10 parallel creates: exactly 1 succeeds.    |
| Update    | one `findOneAndUpdate({ _id, version }, { $set, $inc })` | A stale `version` matches nothing. A second read then tells "changed" (`VersionConflictError`, with the current version) apart from "gone" (`ContactNotFoundError`). |
| Delete    | one `deleteOne({ _id[, version] })`                      | Same matching as update when a version is given.                                                                                                                     |
| List      | `find` and `countDocuments` run in parallel              | Two separate reads, so `total` can be briefly inconsistent with `items` while writes land.                                                                           |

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
- **Guards:** it refuses to run when `NODE_ENV=production` or when migrations are pending.
- **Determinism:** the same `--seed` repeats the people, but timestamps are relative to "now",
  so they shift between days. Tests pass a fixed `refDate`.

## Testing

```bash
npm run db:up && npm test
```

API tests are integration tests against the real MongoDB from docker-compose. Each test file
creates its own `contacts_test_<random>` database, migrates it, and drops it afterwards, so tests
are isolated and can run in parallel. A real engine is used on purpose: uniqueness races,
validator behaviour and query plans are exactly what these tests check, and an in-memory fake
wouldn't prove them.

Current coverage (44 tests):

- migrations: idempotent, expected indexes, validator rejects malformed docs
- repository: input normalization, case-insensitive email uniqueness, concurrent duplicate
  creates, versioned update/delete (including two concurrent updates on the same version),
  NotFound vs Conflict
- list: deterministic sort including exact-name ties, gap-free pagination, prefix and
  accent-insensitive search, regex escaping, index usage via `explain()`
- seed: deterministic output, every generated row valid, unique emails, planted ties, batched
  insert, duplicate skip on re-run, reset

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
- **The Vite dev proxy puts the UI and API on one origin**, so no CORS setup is needed during
  development. How production serves them is decided in step 8.
- **Strict compiler settings** (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) catch
  more bugs, at the cost of some extra annotation.
- **The official driver, not Mongoose.** Queries, indexes and atomic writes stay explicit and
  visible. Validation lives in the API's JSON Schemas (step 3), not in an ODM layer as well.
- **The repository returns domain errors, not HTTP errors.** The HTTP layer (step 3) decides
  status codes, and the data layer can be tested without HTTP.
- **Offset pagination**, because the brief specifies `page`/`pageSize`. Deep pages cost
  `O(skip)`. At scale I'd switch to keyset (cursor) pagination on the same indexes.
- **UUID v4 ids.** Random UUIDs spread inserts across the `_id` index instead of appending at one
  end. That doesn't matter at this scale. UUID v7 would keep insert order if it ever did.

## Progress

- [x] **1. Scaffold:** workspaces, strict TypeScript, ESLint/Prettier, Fastify and React shells,
      local MongoDB via Docker, a health check, graceful shutdown, one API smoke test
- [x] **2. Data layer:** Mongo connection plugin, idempotent migration runner with a startup
      guard, collection validator, indexes, repository with race-safe unique email and versioned
      update/delete, 37 integration tests
- [ ] 3. API core: CRUD routes, validation, structured errors, pagination/search/sort parameters
- [ ] 4. Optimistic concurrency over HTTP (`ETag` / `If-Match`)
- [ ] 5. OpenAPI contract and operability (readiness check, correlation IDs, logging)
- [ ] 6. Web UI
- [ ] 7. Test suite (API integration, UI, e2e)
- [ ] 8. Delivery: Dockerfiles, CI, cloud deployment notes

## Known gaps / next steps

- The repository already supports versioned updates and deletes, so step 4 is now only the HTTP
  side: `ETag` and `If-Match` headers and their status codes.
- `npm test` needs MongoDB running. CI will start it as a service container (step 8).
