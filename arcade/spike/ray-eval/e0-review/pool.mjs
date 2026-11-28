"use strict";
// E0 review: run a list of node jobs with a fixed number at a time (other agents share the machine).  pool(jobs, n): jobs = [[script, ...args]].
import { spawn } from 'node:child_process';
import { HERE } from './rlib.mjs';
export function pool(jobs, n = 6) {
  return new Promise((resolve, reject) => {
    let next = 0, running = 0, failed = 0;
    const start = () => {
      while (running < n && next < jobs.length) {
        const args = jobs[next++];
        running++;
        const p = spawn(process.execPath, args, { cwd: HERE, stdio: ['ignore', 'inherit', 'inherit'] });
        p.on('exit', (code) => { running--; if (code) failed++; if (next >= jobs.length && !running) (failed ? reject(new Error(`${failed} jobs failed`)) : resolve()); else start(); });
      }
    };
    start();
  });
}
