"use strict";
// E0 review: all annealing chains (6 per list, colw and metric total / cast; 40,000 exact steps each), N at a time.  node run-anneal.mjs [N]
import { pool } from './pool.mjs';
const jobs = [];
for (const key of ['m32/2', 'vaults/2', 'm16/2', 'm32/4', 'vaults/4', 'm16/4']) for (const m of ['total', 'cast']) for (let c = 0; c < 6; c++) {
  const [l, w] = key.split('/');
  jobs.push(['anneal.mjs', l, w, m, String(c), '40000']);
}
await pool(jobs, +(process.argv[2] ?? 6));
console.log('anneal done');
