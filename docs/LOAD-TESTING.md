# Load testing

k6 load tests and their results. Back to the [README](../README.md).

[k6](https://k6.io) scripts in [`load/`](../load/) run against **the production image**, limited to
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

`LOAD_SEED_COUNT` changes the data size. Rebuild the image after code changes:
`docker compose --profile load build load-app`.

### Watching a run and reading the results

- **Live dashboard:** while a test runs, open **http://localhost:5665**. It's k6's built-in web
  dashboard, with request rate, response times, active users and errors updating as the test
  runs. It's published on localhost only, and appears once seeding finishes and k6 starts.
- **HTML report** (`load/results/<test>-report.html`, e.g. `stress-report.html`): the same
  graphs, saved when the run ends. **This is where to read measured peak throughput and when
  latency changed**, rather than estimating from the totals. Open it in any browser.
- **JSON summary** (`load/results/<test>.json`): totals and percentiles for the whole run, plus
  each threshold. In this format, a threshold showing `false` means it was _not_ crossed, i.e. it
  passed.

Each test type overwrites its own files, so the folder always holds the latest run of each. It's
gitignored. To keep a run, copy its files somewhere else first.

## What runs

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

## Results (laptop, Docker Desktop, 100k contacts, app limited to 1 vCPU)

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

## Running against staging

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
