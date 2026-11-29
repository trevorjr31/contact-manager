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
npm run load:capacity      # raise the request rate until targets fail: measures maximum throughput
npm run load:analyze       # per-10s table of the last capacity run, and the measured capacity
npm run load:stats         # (second terminal) record app/MongoDB CPU and memory during a run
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

## Capacity test (finding the maximum)

`load:capacity` ([`load/capacity.js`](../load/capacity.js)) answers **"what's the most this
setup can serve?"**, which the other tests can't.

- **It drives a request rate, not a number of users** (k6's `ramping-arrival-rate`, an open
  model). Requests arrive on schedule whether or not the server keeps up, so once it saturates,
  a queue builds and latency climbs. With fixed users (load and stress), a struggling server gets
  fewer requests, because each user waits, and that hides the limit.
- **The rate doubles each step:** 10 → 25 → 50 → 100 → 200 → 400 → 800 → 1,600 req/s, 1 minute
  each. `MAX_RATE`, `STEP` and `MAX_VUS` change the shape.
- **One request per iteration,** from a read-only mix: 50% list pages (sorts and pages, mostly
  near the start, sometimes deep), 30% prefix searches, 20% opening a contact. There's no think
  time. Being read-only makes it safe against production.
- **It stops itself at the limit:** p95 over **500 ms** or errors over **1%** abort the run,
  checked continuously after a 20-second warm-up.

**Reading the result:**

1. `npm run load:analyze` reads `load/results/capacity.csv` (every request, with timestamps) and
   prints a per-10-second table: request rate, p50, p95, p99 and errors. **Capacity is the
   highest rate in a window that still met both targets.** It also names the first window that
   didn't.
2. `load/results/capacity-report.html` shows the same run as graphs.
3. If `load:stats` was running, `load/results/stats.csv` and its peak line show what ran out
   first. The app and MongoDB are each capped at 1 vCPU, so whichever sits near 100% is the
   limit.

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

MongoDB was uncapped for every run except the second capacity run below.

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
