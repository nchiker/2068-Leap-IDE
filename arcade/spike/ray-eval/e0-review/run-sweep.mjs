"use strict";
// E0 review: cand.mjs then the sweep shards of (list, colw).  node run-sweep.mjs <list> <colw> [shards] [at a time]
import { pool } from './pool.mjs';
const [name, colw, n = '6', at = '6'] = process.argv.slice(2);
await pool([['cand.mjs', name, colw]], 1);
await pool(Array.from({ length: +n }, (_, s) => ['sweep.mjs', name, colw, String(s), n]), +at);
console.log(`sweeps ${name} ${colw} done`);
