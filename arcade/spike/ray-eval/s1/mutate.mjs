"use strict";
// mutate.mjs -- S1 CONTRACT section 3: the unchanged build, the seeded fault and every mutant of mutants.mjs, each in its own process and
// tree (mcheck.mjs), 3 at a time.  Prints a table; exit 1 when the unchanged build fails a check or the seeded fault is not caught.
//   node mutate.mjs
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { HERE } from './tree.mjs';
import { MUTANTS } from './mutants.mjs';

const jobs = ['none', 'seeded', ...MUTANTS.map((_, i) => String(i))];
const res = {};
const run = (w) => new Promise((ok) => {
  const p = spawn('node', [join(HERE, 'mcheck.mjs'), w], { stdio: ['ignore', 'pipe', 'pipe'] });
  let o = '';
  p.stdout.on('data', (d) => { o += d; });
  p.stderr.on('data', (d) => { o += d; });
  p.on('close', () => { const line = o.split('\n').find((l) => l.startsWith('{')); res[w] = line ? JSON.parse(line) : { name: w, status: 'error', detail: o.slice(-300) }; ok(); });
});
let i = 0;
await Promise.all(Array.from({ length: 3 }, async () => { while (i < jobs.length) await run(jobs[i++]); }));
const rows = jobs.map((w) => res[w]);
for (const r of rows) console.log(`| ${r.name} | ${r.status} | ${r.by ?? '-'} | ${(r.detail || '').replace(/\|/g, '/')} |`);
const muts = rows.slice(2), caught = muts.filter((r) => r.status === 'caught').length, refused = muts.filter((r) => r.status === 'refused').length;
console.log(`\nmutants: ${muts.length}, caught ${caught}, missed ${muts.filter((r) => r.status === 'missed').length}, refused (did not build) ${refused}, errors ${muts.filter((r) => r.status === 'error').length}`);
const ok = rows[0].status === 'missed' && rows[1].status === 'caught';
console.log(ok ? 'the unchanged build passes every check; the seeded fault is caught' : 'FAIL: the unchanged build or the seeded fault did not behave');
process.exit(ok ? 0 : 1);
