"use strict";
// fuse.mjs -- S1 CONTRACT (b), Fuse: the contention harness of ../contention (its method and limits, unchanged) run on the S1 build.
// The contention folder is copied into the S1 tree, so its lib.mjs builds its runtime variants from the S1 runtime (stock: RAY_RAM at
// $5B00 as in v4; code-moved: RAY_RAM at $B800, uncontended) and its tsrun.mjs checks every sample against E0's figure of the S1 build.
//   node fuse.mjs [variant ...]        default: stock code-moved; all 400 poses of every list at colw 4 and 2, 8 phases (as contention/'s A)
//   -> build/fuse-<variant>.json, and the table printed against contention/report-fuse.txt's v4 figures
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import { buildVariant } from './variants.mjs';
import { HERE, BUILD } from './tree.mjs';

const want = process.argv.slice(2).length ? process.argv.slice(2) : ['stock', 'code-moved'];
const t = buildVariant('s1');
const CDIR = join(t.out, 'arcade/spike/ray-eval/contention');
cpSync(join(HERE, '../contention'), CDIR, { recursive: true, filter: (s) => !s.includes('/build') });
const C = await import(pathToFileURL(join(CDIR, 'lib.mjs')).href);
let failed = 0;
const run = (args) => new Promise((ok) => {
  const p = spawn('node', args, { cwd: CDIR, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, FUSE_TIMEOUT: '1500', ARCADE_JOB_TAG: `s1fuse-${process.pid}-${Math.random().toString(36).slice(2, 8)}` } });
  let o = '';
  p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; });
  p.on('close', (code) => { process.stdout.write(o); if (code) { failed++; console.log(`FAILED (${code}): ${args.join(' ')}`); } ok(code); });
});
const carts = [];
for (const variant of want) for (const list of C.LISTS) for (const colw of C.COLWS) carts.push(C.buildCart({ variant, list, colw, idx: [...Array(400).keys()], nphase: 8, frameT: 58688, fault: -1, tag: `s1-${variant}-${list}-${colw}` }));
let i = 0;
await Promise.all(Array.from({ length: Math.max(1, Math.min(4, cpus().length - 6)) }, async () => {
  while (i < carts.length) { const c = carts[i++]; await run(['tsrun.mjs', c.dir]); await run(['fuse.mjs', c.dir]); }
}));
const fmt = (v) => Math.round(v).toLocaleString('en-US');
const rows = {};
for (const c of carts) {
  const ts = JSON.parse(readFileSync(join(c.dir, 'tsrun.json'), 'utf8')), fu = JSON.parse(readFileSync(join(c.dir, 'fuse.json'), 'utf8'));
  const bad = C.badPictures(c, fu.samples);
  if (bad.length) { failed++; console.log(`FAILED: ${c.spec.tag}: ${bad.length} Fuse samples with a wrong picture`); }
  const ray = fu.samples.filter((s) => s.type === 1), tray = ts.samples.filter((s) => s.type === 1);
  const perPose = new Map();
  for (const s of ray) perPose.set(s.k, [...(perPose.get(s.k) || []), s.t]);
  const means = [...perPose.values()].map((a) => a.reduce((x, y) => x + y, 0) / a.length);
  rows[c.spec.tag] = { variant: c.spec.variant, list: c.spec.list, colw: c.spec.colw, fuseWorst: Math.max(...ray.map((s) => s.t)), fuseMean: means.reduce((x, y) => x + y, 0) / means.length,
    tsWorst: Math.max(...tray.map((s) => s.t)), tsMean: tray.reduce((x, s) => x + s.t, 0) / tray.length };
}
// v4 (contention/report-fuse.txt, table A: stock; table C gives the code-moved mean difference only)
const V4 = {}, rep = readFileSync(join(HERE, '../contention/report-fuse.txt'), 'utf8');
for (const m of rep.matchAll(/^\| (m16|m32|vaults) \| ([24]) \| 400 \| ([\d,]+) \/ ([\d,]+) \| ([\d,]+) \/ ([\d,]+) \|/gm)) V4[`${m[1]}/${m[2]}`] = { tsW: +m[3].replace(/,/g, ''), tsM: +m[4].replace(/,/g, ''), fW: +m[5].replace(/,/g, ''), fM: +m[6].replace(/,/g, '') };
console.log('\n| S1 variant | list | colw | S1 TSRun worst / mean | S1 Fuse worst / mean | v4 stock Fuse worst / mean (report-fuse.txt A) | S1 - v4 under Fuse, worst / mean |');
console.log('|---|---|---|---|---|---|---|');
for (const r of Object.values(rows)) {
  const v = V4[`${r.list}/${r.colw}`];
  console.log(`| ${r.variant} | ${r.list} | ${r.colw} | ${fmt(r.tsWorst)} / ${fmt(r.tsMean)} | ${fmt(r.fuseWorst)} / ${fmt(r.fuseMean)} | ${fmt(v.fW)} / ${fmt(v.fM)} | ${fmt(r.fuseWorst - v.fW)} / ${fmt(r.fuseMean - v.fM)} |`);
}
writeFileSync(join(BUILD, 'fuse.json'), JSON.stringify(rows) + '\n');
console.log(failed ? `FAIL: ${failed} runs or checks failed` : 'all runs and checks ok (TSRun per-sample checks of contention/tsrun.mjs, Fuse pictures)');
process.exit(failed ? 1 : 0);
