#!/usr/bin/env node
// Samples CPU and memory of the load-test containers every 2 s while a test runs, so the report
// can say WHICH part ran out first. Start it in a second terminal before the test; Ctrl+C to stop.
//   node load/stats.mjs [output=load/results/stats.csv]
// The app is capped at 1 vCPU, so ~100% CPU means it is saturated. MongoDB is not capped.
import { execFile } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';

const out = process.argv[2] ?? 'load/results/stats.csv';
const CONTAINERS = ['contact-manager-load-app-1', 'contact-manager-mongo-1'];
writeFileSync(out, 'time,container,cpu_percent,mem_used\n');
const peak = {};

function sample() {
  execFile(
    'docker',
    ['stats', '--no-stream', '--format', '{{.Name}},{{.CPUPerc}},{{.MemUsage}}', ...CONTAINERS],
    (err, stdout) => {
      if (err) return; // a container isn't running (yet): try again next tick
      const time = new Date().toISOString();
      for (const line of stdout.trim().split('\n')) {
        const [name, cpu, mem] = line.split(',');
        const used = mem.split('/')[0].trim();
        const cpuNum = parseFloat(cpu);
        appendFileSync(out, `${time},${name},${cpuNum},${used}\n`);
        peak[name] = Math.max(peak[name] ?? 0, cpuNum);
        process.stdout.write(
          `${time.slice(11, 19)}  ${name.replace('contact-manager-', '').padEnd(12)} cpu ${cpu.padStart(7)}  mem ${used}\n`,
        );
      }
    },
  );
}
sample();
const timer = setInterval(sample, 2000);
process.on('SIGINT', () => {
  clearInterval(timer);
  console.log(
    '\nPeak CPU:',
    Object.entries(peak)
      .map(([n, c]) => `${n.replace('contact-manager-', '')} ${c.toFixed(0)}%`)
      .join(', '),
  );
  console.log(`Samples written to ${out}`);
  process.exit(0);
});
