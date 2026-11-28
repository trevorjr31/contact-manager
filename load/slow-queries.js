// mongosh script: the slowest queries MongoDB recorded during a load run (profiler: >50 ms).
// `planSummary` shows COLLSCAN when a query isn't using an index.
const rows = db.system.profile
  .find(
    { ns: /contacts_load\.contacts/ },
    {
      op: 1,
      millis: 1,
      planSummary: 1,
      'command.filter': 1,
      'command.sort': 1,
      'command.skip': 1,
      ts: 1,
    },
  )
  .sort({ millis: -1 })
  .limit(15)
  .toArray();
print(
  rows.length
    ? `Slowest ${rows.length} contact queries over 50 ms:`
    : 'No contact queries over 50 ms. Nice.',
);
rows.forEach((r) =>
  print(
    `${String(r.millis).padStart(5)} ms  ${r.op}  ${r.planSummary || ''}  filter=${JSON.stringify(r.command && r.command.filter)} sort=${JSON.stringify(r.command && r.command.sort)} skip=${r.command && r.command.skip}`,
  ),
);
