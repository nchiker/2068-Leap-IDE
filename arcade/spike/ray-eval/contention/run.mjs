"use strict";
// Build and run every cartridge of CONTRACT.md.  TSRun's times come from running each cartridge itself.
//   (first: node ../../../tools/build-runtime-v4.mjs.  Then node report.mjs fuse and node report.mjs zesarux check the limits.)
//   node run.mjs fuse       the 24 full-set cartridges (4 variants x 3 lists x 2 colw, 8 phases) on TSRun and Fuse
//   node run.mjs extra      Fuse: 64 phases for each list's worst-total pose (stock, uncontended); the fault cartridge; the repeat run
//   node run.mjs zesarux    the subset cartridges (chosen from the Fuse results) on TSRun and ZEsarUX, the fault cartridge, the repeat
// A failed check is printed and the exit status is 1; the other runs go on.
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { cpus } from 'node:os';
import { HERE, BUILD, LISTS, COLWS, POSES, VARIANTS, buildCart, mapDef, R, badPictures } from './lib.mjs';
import { machine } from '../e0/lib.mjs';

const stage = process.argv[2];
let failed = 0;
let jobNo = 0;
const run = (cmd, args) => new Promise((res) => {
  // ARCADE_JOB_TAG: every child that builds runtime v4 (e0/lib.mjs) gets its own work directory (parallel children raced on one)
  const p = spawn(cmd, args, { cwd: HERE, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, FUSE_TIMEOUT: '900', ARCADE_JOB_TAG: `contention-${process.pid}-${jobNo++}` } });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  const kill = setTimeout(() => p.kill('SIGKILL'), 1800000);
  p.on('close', (code) => { clearTimeout(kill); process.stdout.write(out); if (code) { failed++; console.log(`FAILED (${code}): ${cmd} ${args.join(' ')}`); } res(code); });
});
async function pool(jobs, n = Math.max(1, cpus().length - 2)) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < jobs.length) await jobs[i++](); })); }

/** E0's T on stock v4, cold, for every pose of a list at colw (cached). */
const e0c = new Map();
export function e0Times(list, colw) {
  const key = `${list}/${colw}`;
  if (!e0c.has(key)) {
    const E = machine(mapDef(list), colw);
    e0c.set(key, POSES[list].poses.map((p, k) => { E.cold(p); return R.renderAt(E.m, E.S, p, k & 1).t; }));
  }
  return e0c.get(key);
}
const argmax = (a) => a.reduce((b, v, i) => (v > a[b] ? i : b), 0);
const ALL = [...Array(400).keys()];
const json = (tag, name) => JSON.parse(readFileSync(join(BUILD, 'carts', tag, name), 'utf8'));

async function tsAndFuse(carts) {
  await pool(carts.map((c) => async () => { await run('node', ['tsrun.mjs', c.dir]); await run('node', ['fuse.mjs', c.dir]); }));
  for (const c of carts) {
    try {
      const bad = badPictures(c, json(c.spec.tag, 'fuse.json').samples), want = c.spec.fault >= 0 ? [c.spec.fault] : [];
      if (JSON.stringify(bad) !== JSON.stringify(want)) { failed++; console.log(`FAILED: ${c.spec.tag} fuse pictures differ at [${bad.slice(0, 10)}] (${bad.length}), expected [${want}]`); }
      else if (want.length) console.log(`${c.spec.tag} fuse: the fault is detected (sample ${want})`);
    } catch (e) { failed++; console.log(`FAILED: ${c.spec.tag}: ${e.message}`); }
  }
}

/** The ZEsarUX subset of CONTRACT section 2. */
function subset(list, colw) {
  const pick = new Set(), poses = POSES[list].poses;
  poses.forEach((p, k) => { if (p.tag === 'spike16' || k % 10 === 0) pick.add(k); });
  pick.add(argmax(e0Times(list, colw)));
  const worst = new Map();
  for (const s of json(`f-stock-${list}-${colw}`, 'fuse.json').samples) if (s.type === 1) worst.set(s.k, Math.max(worst.get(s.k) || 0, s.t));
  [...worst].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 8).forEach(([k]) => pick.add(k));
  return [...pick].sort((a, b) => a - b);
}

if (stage === 'fuse') {
  const carts = [];
  for (const variant of Object.keys(VARIANTS)) for (const list of LISTS) for (const colw of COLWS) carts.push(buildCart({ variant, list, colw, idx: ALL, nphase: 8, frameT: 58688, fault: -1, tag: `f-${variant}-${list}-${colw}` }));
  await tsAndFuse(carts);
} else if (stage === 'extra') {
  const carts = [];
  for (const variant of ['stock', 'uncontended']) for (const list of LISTS) for (const colw of COLWS) carts.push(buildCart({ variant, list, colw, idx: [argmax(e0Times(list, colw))], nphase: 64, frameT: 58688, fault: -1, tag: `w64-${variant}-${list}-${colw}` }));
  carts.push(buildCart({ variant: 'stock', list: 'm16', colw: 4, idx: [0, 1, 2], nphase: 2, frameT: 58688, fault: 9, tag: 'fault-f' }));
  await tsAndFuse(carts);
  await run('node', ['fuse.mjs', join(BUILD, 'carts', 'f-stock-m32-4'), 'fuse2.json']);
} else if (stage === 'zesarux') {
  const carts = [];
  for (const variant of Object.keys(VARIANTS)) for (const list of LISTS) for (const colw of COLWS) carts.push(buildCart({ variant, list, colw, idx: subset(list, colw), nphase: 4, frameT: 69888, fault: -1, tag: `z-${variant}-${list}-${colw}` }));
  carts.push(buildCart({ variant: 'stock', list: 'm16', colw: 4, idx: [0, 1, 2], nphase: 2, frameT: 69888, fault: 9, tag: 'fault-z' }));
  await pool(carts.map((c) => async () => { await run('node', ['tsrun.mjs', c.dir]); }));
  for (const c of carts) {
    if (await run('python3', ['zesarux.py', c.dir])) continue;
    const bad = badPictures(c, json(c.spec.tag, 'zesarux.json').samples), want = c.spec.fault >= 0 ? [c.spec.fault] : [];
    if (JSON.stringify(bad) !== JSON.stringify(want)) { failed++; console.log(`FAILED: ${c.spec.tag} zesarux pictures differ at [${bad.slice(0, 10)}] (${bad.length}), expected [${want}]`); }
    else if (want.length) console.log(`${c.spec.tag} zesarux: the fault is detected (sample ${want})`);
  }
  await run('python3', ['zesarux.py', join(BUILD, 'carts', 'z-stock-m32-4'), '--out', 'zesarux2.json']);
} else { console.log('stage: fuse | extra | zesarux'); process.exit(2); }
console.log(failed ? `${failed} runs or checks FAILED` : `stage ${stage}: all runs and checks ok`);
process.exit(failed ? 1 : 0);
