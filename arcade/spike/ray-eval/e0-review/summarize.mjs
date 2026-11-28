"use strict";
// E0 review: summary of the sweeps and the annealing runs (build/*.json) -> build/summary.json and a printed table.
//   node summarize.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD, METRICS } from './rlib.mjs';

const files = readdirSync(BUILD);
const out = {};
const q = (a) => { if (!a.length) return '-'; const s = [...a].sort((u, v) => u - v); return `${s[0]} .. ${s[s.length - 1]} (median ${s[s.length >> 1]}, n ${s.length})`; };
for (const key of ['m16/4', 'm16/2', 'm32/4', 'm32/2', 'vaults/4', 'vaults/2']) {
  const [name, colw] = key.split('/');
  const sw = files.filter((f) => f.startsWith(`sweep-${name}-${colw}-`)).map((f) => JSON.parse(readFileSync(join(BUILD, f), 'utf8')));
  const an = files.filter((f) => f.startsWith(`anneal-${name}-${colw}-`)).map((f) => JSON.parse(readFileSync(join(BUILD, f), 'utf8')));
  let cand = null;
  try { cand = JSON.parse(readFileSync(join(BUILD, `cand-${name}-${colw}.json`), 'utf8')); } catch { /* not run */ }
  if (!sw.length && !an.length) continue;
  const row = { record: cand?.record, calib: cand?.calib, sweep: {}, anneal: {} };
  for (const [k, m] of METRICS.entries()) {
    const bests = sw.map((s) => s.best[m]).filter(Boolean);
    const b = bests.reduce((x, y) => (!x || y[m] > x[m] ? y : x), null);
    const errsTop = sw.flatMap((s) => s.errors.filter((e) => e[0] === k && e[2] >= -400).map((e) => e[1]));
    const errsAll = sw.flatMap((s) => s.errors.filter((e) => e[0] === k).map((e) => e[1]));
    row.sweep[m] = { best: b, pairs: sw.reduce((s, x) => s + x.pairs, 0), exact: sw.reduce((s, x) => s + x.exactPoses, 0), above: sw.flatMap((s) => s.above.filter((a) => a.metric === m)),
      errTop: q(errsTop), errAll: q(errsAll), errTopMax: errsTop.length ? Math.max(...errsTop) : null };
    const a = an.filter((x) => x.metric === m);
    if (a.length) row.anneal[m] = { chains: a.length, best: a.reduce((x, y) => (y.best[m] > x.best[m] ? y : x)).best, ends: a.map((x) => x.best[m]).sort((u, v) => v - u) };
  }
  out[key] = row;
  for (const m of METRICS) {
    const s = row.sweep[m], a = row.anneal[m];
    console.log(`${key} ${m}: record ${row.record?.[m]}; sweep ${s.best ? `${s.best[m]} at (${s.best.x}, ${s.best.y}, ${s.best.a})` : '-'} [${s.pairs} pairs, ${s.exact} exact, ${s.above.length} above]; exact - model near the top ${s.errTop}${a ? `; anneal best ${a.best[m]} at (${a.best.x}, ${a.best.y}, ${a.best.a}), chain ends ${a.ends.join(' ')}` : ''}`);
  }
}
writeFileSync(join(BUILD, 'summary.json'), JSON.stringify(out, null, 1) + '\n');
