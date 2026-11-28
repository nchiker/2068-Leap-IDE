"use strict";
// E0 review: re-runs the supplementary fixture (supplement.json) on runtime v4 with e0's checks, and compares with the e0 set's worst.
//   node rerun.mjs            exit 1 when a check fails
// Every pose: cold state as e0 (amendment 1), the picture check of e0 (window pre-filled with garbage, ray arrays, attributes, nothing
// outside the window), DDA steps against the reference, and the split sum against an independent callRoutine on a fresh machine.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HERE, mapDef, machine, rng, R, e0Poses, METRICS, isLegal } from './rlib.mjs';

const SUP = JSON.parse(readFileSync(join(HERE, 'supplement.json'), 'utf8'));
const fix = e0Poses().lists;
let failed = 0;
const fail = (s) => { failed++; console.log('FAIL  ' + s); };
const fmt = (v) => v.toLocaleString('en-US');
console.log('| list | colw | metric | pose (x, y, angle) | why | total | cast | draw | e0 set worst of the metric | above |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const [key, poses] of Object.entries(SUP.poses)) {
  const [name, cw] = key.split('/'), colw = +cw, def = mapDef(name), M = machine(def, colw), M2 = machine(def, colw), r = rng(0xED00 + colw);
  const e0w = Object.fromEntries(METRICS.map((k) => [k, 0]));
  for (const p of fix[name].poses) { M.cold(p); const x = M.measure(p); for (const k of METRICS) e0w[k] = Math.max(e0w[k], x[k]); }
  for (const [i, p] of poses.entries()) {
    if (!isLegal(def, p)) { fail(`${key} ${JSON.stringify(p)}: not a legal pose`); continue; }
    M.cold(p);
    const { bad, cast, result } = M.checkPicture(p, i & 1, r, () => M.measure(p, i & 1));
    if (bad.length) fail(`${key} ${JSON.stringify(p)}: picture: ${bad.join(' | ')}`);
    if (result.steps !== cast.steps) fail(`${key} ${JSON.stringify(p)}: DDA steps ${result.steps}, reference ${cast.steps}`);
    M2.cold(p);
    const t = R.renderAt(M2.m, M2.S, p, (i & 1) ^ 1).t;
    if (t !== result.total || result.setup + result.cast + result.draw + result.other !== t) fail(`${key} ${JSON.stringify(p)}: split / callRoutine disagree`);
    for (const k of ['total', 'cast', 'draw']) if (p.expect && p.expect[k] !== undefined && p.expect[k] !== result[k]) fail(`${key} ${JSON.stringify(p)}: ${k} ${result[k]}, recorded ${p.expect[k]}`);
    const m = p.metric;
    console.log(`| ${name} | ${colw} | ${m ?? '-'} | (${p.x}, ${p.y}, ${p.a}) | ${p.why} | ${fmt(result.total)} | ${fmt(result.cast)} | ${fmt(result.draw)} | ${m ? fmt(e0w[m]) : '-'} | ${m ? (result[m] - e0w[m] > 0 ? '+' : '') + fmt(result[m] - e0w[m]) : '-'} |`);
  }
}
console.log(failed ? `\nFAIL: ${failed}` : '\nPASS: every pose is legal, its picture equals the reference bit for bit, steps and split agree, figures as recorded');
process.exit(failed ? 1 : 0);
