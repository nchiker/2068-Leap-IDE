"use strict";
// E0 review: all dense passes (6 at a time).  node run-dense.mjs
import { pool } from './pool.mjs';
import { SHARDS } from './rlib.mjs';
const jobs = [];
for (const [k, n] of Object.entries(SHARDS)) { const [l, c] = k.split('/'); for (let s = 0; s < n; s++) jobs.push(['dense.mjs', l, c, String(s), String(n)]); }
jobs.sort((a, b) => (b[2] === '2') - (a[2] === '2'));   // the long ones first
await pool(jobs, +(process.argv[2] ?? 6));
console.log('dense passes done');
