"use strict";
// E0: all six searches (three lists x colw 4 and 2), as parallel child processes.
//   node search-all.mjs             search.mjs
//   node search-all.mjs probe       probe.mjs (afterwards)
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { availableParallelism } from 'node:os';
import { R, HERE, LISTS, COLWS } from './lib.mjs';

R.runtime();                                   // build runtime v4 once; each child then uses its own work directory (ARCADE_JOB_TAG)
const jobs = LISTS.flatMap((l) => COLWS.map((c) => [l, String(c)]));
let failed = 0;
const SCRIPT = process.argv[2] === 'probe' ? 'probe.mjs' : 'search.mjs';
async function worker() {
  for (let j; (j = jobs.shift());) {
    await new Promise((done) => spawn(process.execPath, [join(HERE, SCRIPT), ...j], { stdio: 'inherit', env: { ...process.env, ARCADE_JOB_TAG: `e0-${SCRIPT[0]}-${j[0]}-${j[1]}` } }).on('exit', (code) => { if (code) failed++; done(); }));
  }
}
await Promise.all(Array.from({ length: Math.max(1, Math.min(6, availableParallelism() - 2)) }, worker));
console.log(failed ? `${failed} searches FAILED` : 'all searches finished');
process.exit(failed ? 1 : 0);
