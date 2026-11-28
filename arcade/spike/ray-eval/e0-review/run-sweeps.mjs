"use strict";
// E0 review: run-sweep.mjs for several (list, colw) in turn.  node run-sweeps.mjs <list/colw> ... (3 shards each, 3 at a time)
import { pool } from './pool.mjs';
for (const key of process.argv.slice(2)) { const [l, c] = key.split('/'); await pool([['run-sweep.mjs', l, c, '3', '3']], 1); }
console.log('all sweeps done');
