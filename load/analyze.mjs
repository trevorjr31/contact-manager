#!/usr/bin/env node
// Turns k6's per-request CSV output into a per-window table and the measured capacity.
//   node load/analyze.mjs load/results/capacity.csv [windowSeconds=10]
// Capacity = the highest window request rate that still met the targets (p95 < 500 ms, < 1% errors).
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

const file = process.argv[2] ?? 'load/results/capacity.csv';
const WINDOW = Number(process.argv[3] ?? 10);
const P95_LIMIT = 500;
const ERR_LIMIT = 0.01;

const windows = new Map(); // windowIndex -> { durations: number[], failed: number, total: number }
let cols;
let t0 = Infinity;
const rows = [];

const rl = createInterface({ input: createReadStream(file) });
for await (const line of rl) {
  if (!cols) {
    cols = Object.fromEntries(line.split(',').map((c, i) => [c, i]));
    continue;
  }
  const f = line.split(',');
  const metric = f[cols.metric_name];
  if (metric !== 'http_req_duration' && metric !== 'http_req_failed') continue;
  // Requests made in setup() (sign-in, id pool) aren't part of the measured load.
  if (f[cols.scenario] !== 'capacity') continue;
  const ts = Number(f[cols.timestamp]);
  t0 = Math.min(t0, ts);
  rows.push([metric, ts, Number(f[cols.metric_value])]);
}
for (const [metric, ts, value] of rows) {
  const w = Math.floor((ts - t0) / WINDOW);
  const s = windows.get(w) ?? { durations: [], failed: 0, total: 0 };
  if (metric === 'http_req_duration') {
    s.durations.push(value);
    s.total++;
  } else if (value === 1) {
    s.failed++;
  }
  windows.set(w, s);
}

const pct = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
const table = [...windows.entries()]
  .sort((a, b) => a[0] - b[0])
  .map(([w, s]) => {
    const d = s.durations.sort((a, b) => a - b);
    const rate = s.total / WINDOW;
    const p95 = pct(d, 95);
    const errRate = s.total ? s.failed / s.total : 0;
    return {
      t: w * WINDOW,
      rate,
      p50: pct(d, 50),
      p95,
      p99: pct(d, 99),
      errRate,
      ok: p95 < P95_LIMIT && errRate < ERR_LIMIT,
    };
  });

if (table.length === 0) {
  console.error(`No capacity-scenario requests found in ${file}`);
  process.exit(1);
}
// The last window is usually partial (the test aborted mid-window): ignore it for capacity.
const complete = table.slice(0, -1).length ? table.slice(0, -1) : table;

console.log(`window  req/s    p50 ms   p95 ms   p99 ms   errors  within targets`);
for (const r of table) {
  console.log(
    `${String(r.t).padStart(4)}s  ${r.rate.toFixed(1).padStart(6)}  ${r.p50.toFixed(0).padStart(7)}  ${r.p95.toFixed(0).padStart(7)}  ${r.p99.toFixed(0).padStart(7)}  ${(r.errRate * 100).toFixed(2).padStart(5)}%  ${r.ok ? 'yes' : 'NO'}`,
  );
}
const passing = complete.filter((r) => r.ok);
const best = passing.reduce((a, b) => (b.rate > a.rate ? b : a), passing[0]);
const firstFail = complete.find((r) => !r.ok);
console.log('');
if (best) {
  console.log(
    `Capacity: ${best.rate.toFixed(1)} req/s with p95 ${best.p95.toFixed(0)} ms (window at ${best.t}s)`,
  );
}
console.log(
  firstFail
    ? `First window over the targets: ${firstFail.t}s at ${firstFail.rate.toFixed(1)} req/s (p95 ${firstFail.p95.toFixed(0)} ms, errors ${(firstFail.errRate * 100).toFixed(2)}%)`
    : 'No complete window exceeded the targets (raise MAX_RATE to push further).',
);
