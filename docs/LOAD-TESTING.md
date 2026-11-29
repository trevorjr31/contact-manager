# Load testing

k6 load tests and their results. Back to the [README](../README.md).

[k6](https://k6.io) scripts in [`load/`](../load/) run against **the production image**, limited to
the size of one Cloud Run instance (**1 vCPU, 512 MiB**), with MongoDB also limited to 1 vCPU and
its own `contacts_load` database. That database is reset and seeded with **100,000 contacts** on
every run (fixed seed, so runs are comparable; `LOAD_SEED_COUNT` changes the size). Everything runs
in Docker; nothing needs installing.

## Tests

| Test type  | Command                   | Description                                                                                            |
| ---------- | ------------------------- | ------------------------------------------------------------------------------------------------------ |
| Smoke      | `npm run load:smoke`      | 1 browsing + 1 editing user for 30 s. A quick check that everything works                              |
| Load       | `npm run load:test`       | Ramps to 40 browsing + 10 editing users and holds for 3 min. Do we meet the targets at normal traffic? |
| Stress     | `npm run load:stress`     | Keeps ramping to 200 + 50 users. How does it behave well past normal traffic?                          |
| Soak       | `npm run load:soak`       | 30 + 5 users for 30 min (`SOAK_DURATION=…`). Catches leaks and slow drift                              |
| Contention | `npm run load:contention` | 30 users saving the same contact at once. Proves no update is ever lost                                |
| Login      | `npm run load:login`      | 5 sign-ins per second (`-e RATE=…`). How many logins one instance can absorb                           |
| Capacity   | `npm run load:capacity`   | Raises the request rate until p95 > 500 ms or errors > 1%, then stops. The maximum throughput          |

| Helper                                         | What it does                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------------- |
| `npm run load:analyze`                         | Per-10-second table of the last capacity run, and the measured capacity |
| `npm run load:stats`                           | Run in a second terminal: records app and MongoDB CPU and memory        |
| `npm run load:slow-queries`                    | MongoDB queries slower than 50 ms during the last run                   |
| `npm run load:down`                            | Stops the load-test containers                                          |
| `docker compose --profile load build load-app` | Rebuilds the image after code changes                                   |

## Watching a run and reading the results

- **Live dashboard:** while a test runs, open **http://localhost:5665**. It's k6's built-in web
  dashboard, with request rate, response times, active users and errors updating as the test
  runs. It's published on localhost only, and appears once seeding finishes and k6 starts.

  ![The k6 live dashboard during the capacity run with MongoDB at 1 vCPU](images/capacity-dashboard.png)

- **HTML report** (`load/results/<test>-report.html`): the same graphs, saved when the run ends.
  **This is where to read peak throughput and when latency changed**, rather than estimating from
  the totals. Open it in any browser.

  ![The exported HTML report of the same run](images/capacity-report.png)

  Both screenshots are from the capacity run with MongoDB at 1 vCPU: the request rate (green)
  climbs to about 50/s, and p95 (blue) shoots past 500 ms at the end, which stops the run.

- **JSON summary** (`load/results/<test>.json`): totals and percentiles for the whole run, plus
  each threshold. Its `rate` is the **average over the whole run** (23/s for the run above), not
  the peak. A threshold showing `false` means it was _not_ crossed, i.e. it passed.

Each test type overwrites its own files, so the folder always holds the latest run of each. It's
gitignored. To keep a run, copy its files somewhere else first.

## What runs

| Script          | Used by                   | Traffic                                                                                                                                                                                                                                                                              | Checks                                                                                                          |
| --------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `main.js`       | smoke, load, stress, soak | A fixed number of users with think time. **Browse (~80%):** a list page (80% within the first 10 pages, 20% anywhere up to the last), a prefix search with real seeded names, then open a contact. **Edit (~20%):** create → update with `If-Match` → delete, leaving no data behind | The targets below                                                                                               |
| `contention.js` | contention                | Every user GETs and PUTs the same contact in a tight loop                                                                                                                                                                                                                            | **Every successful save moves the version up by exactly 1** (no lost updates). Every losing race is a clean 412 |
| `login.js`      | login                     | A steady arrival rate of sign-ins (each runs a scrypt hash)                                                                                                                                                                                                                          | p95 < 500 ms, and no requests dropped                                                                           |
| `capacity.js`   | capacity                  | A **request rate**, not a number of users: 10 → 25 → 50 → … → 1,600 req/s, doubling each minute (`MAX_RATE`, `STEP`, `MAX_VUS`). One request per iteration from a read-only mix: 50% list pages, 30% searches, 20% opening a contact. No think time                                  | p95 < 500 ms and errors < 1%, checked continuously after 20 s. **Crossing either stops the run**                |

- **Why capacity uses a rate:** with fixed users, a struggling server gets fewer requests,
  because each user waits for its response, and that hides the limit. With a fixed rate,
  requests keep arriving on schedule, so once the server saturates a queue builds and latency
  climbs.
- **Reading a capacity run:** `npm run load:analyze` reads `load/results/capacity.csv` and prints
  request rate, p50, p95, p99 and errors per 10 seconds. **Capacity is the highest rate in a
  window that still met both targets.** If `load:stats` was running, `load/results/stats.csv`
  shows which container sat near 100% of its vCPU.
- **Auth:** k6 signs in once in `setup()` and shares the session across all users. Otherwise
  the per-IP login limit would stop the test, since every request comes from one IP.
- **Login limit:** the load-test app raises that limit; the limiter itself is covered by the
  API tests.
- **Expected errors:** 409s and 412s are correct responses, so they aren't counted as failures,
  and neither is a 404 when opening a contact that an editing user just deleted.

**Targets for `main.js`** (k6 thresholds; the run fails if any is missed):

- unexpected errors < 1%; checks > 99%
- p95: list and search < 200 ms, contact detail < 100 ms, writes < 300 ms
- p99 across all requests < 500 ms

## Results (laptop, Docker Desktop, 100k contacts, app limited to 1 vCPU)

MongoDB wasn't capped yet for these runs, except the second capacity run. It's now capped at
1 vCPU by default.

| Run                               | Result                                                                                                                             |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `load:test` (≈28 req/s, 50 users) | **All targets met.** 0% errors. p95: list 58 ms, search 41 ms, detail 8 ms, writes ≈6 ms. App peaked at 13% of its vCPU and 51 MiB |
| `load:contention`                 | ≈1,960 req/s on one contact: **2,492 saves, 27,056 clean 412s, every save exactly +1 version, 0 errors**                           |
| `load:login`                      | 5/s: p95 92 ms. 10/s: **over capacity**, throughput levels off at about 8/s and logins queue to about 4 s                          |
| `load:capacity`, MongoDB uncapped | **≈650 req/s** (p95 299 ms, 0% errors). Over the limit at ≈645 req/s (p95 536 ms)                                                  |
| `load:capacity`, MongoDB 1 vCPU   | **≈50 req/s** (p95 499 ms, 0% errors). Then p95 jumped to 3.9 s and the run aborted at 3 min 18 s                                  |

**Capacity: what ran out** (from `load:stats` and `load:slow-queries`)

|                    | MongoDB uncapped (8 cores)  | MongoDB capped at 1 vCPU     |
| ------------------ | --------------------------- | ---------------------------- |
| Capacity           | ≈650 req/s                  | **≈50 req/s**                |
| App CPU at the end | ≈100% of 1 vCPU (the limit) | ≈20%, mostly waiting         |
| MongoDB CPU at end | ≈420%, with headroom        | ≈100% of 1 vCPU (the limit)  |
| Slowest queries    | deep pages ≈500 ms          | **deep pages 6–9 s**, queued |

- **Uncapped**, the single Node process saturates first. MongoDB spreads the expensive queries
  across cores, which hides their cost.
- **Capped at 1 vCPU** (closer to production's small MongoDB VM), the database is the limit,
  and almost all of its time goes to **deep offset pages**. The test sends 10% of requests to a
  random page anywhere in 100,000 contacts. Each one makes MongoDB walk up to 100k index entries
  (`skip=90900`), and on one core those queue behind each other. Shallow pages, searches and
  detail views stay cheap.
- So **the capacity of a small database is set by deep pagination**, not by request count.
  Keyset (cursor) pagination would make every page cost the same as page 1, which should
  raise this number a lot (not measured yet). Users rarely jump to page 4,000, so real
  traffic would sit well above 50 req/s even without it.
- Both runs had k6 on the same laptop. Read them as relative numbers.
- **Production wasn't load-tested.** Its MongoDB runs on a small e2-micro VM, so it would hit the
  same deep-pagination limit as the capped run, and a capacity test would only take the live site
  down to confirm it.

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

- **Deep offset pages are the slowest requests:** `skip=97500` takes about 500 ms with MongoDB on
  8 cores, and 6–9 s when it's queued on 1 vCPU, because MongoDB walks the skipped index entries.
  They're rare in real use (the UI pages step by step), but they're the p99 tail and set the
  capacity of a small database. **Keyset pagination** would make every page O(page size), using the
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
  -e LOAD_USER_EMAIL -e LOAD_USER_PASSWORD \
  grafana/k6:1.4.0 run -e PROFILE=load main.js
```

`-e NAME` with no value passes the variable from your shell, so the password isn't typed on the
command line. Cap Cloud Run's `--max-instances` first (the test then also measures autoscaling),
use a dedicated staging database and login, and never point it at production. There's no staging
environment yet.
