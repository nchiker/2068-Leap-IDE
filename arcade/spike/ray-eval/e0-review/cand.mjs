"use strict";
// E0 review, between the dense pass and the sweeps: the records, the grid-gap calibration and the candidate (cell, angle) pairs.
//   node cand.mjs <list> <colw>    -> build/cand-<list>-<colw>.json
// Record of a metric = the e0 fixture's worst, measured here exactly (cold).  The grid gap of a (cell, angle) = (the model's maximum over all
// 65,536 fraction pairs) - (its maximum over the 34 x 34 grid); measured on 60 seeded pairs drawn from the 3,000 best grid values of each
// metric.  Candidates: every pair whose grid maximum is at least record - (1.5 x the largest gap seen + 150), the best CAP per metric at most.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mapDef, machine, featureFn, dot, NF, weights, BUILD, exactFn, METRICS, e0Poses, dense, rng, LISTS } from './rlib.mjs';

const CAP = 1500, NCAL = 60;
const [name, colwArg] = process.argv.slice(2);
const colw = +colwArg, def = mapDef(name), W = weights(name, colw), feat = featureFn(def, colw), f = new Float64Array(NF);
const M = machine(def, colw), { exact } = exactFn(M);
const fixture = e0Poses().lists[name].poses.map((p) => exact(p));
const record = Object.fromEntries(METRICS.map((k) => [k, Math.max(...fixture.map((e) => e[k]))]));
const D = dense(name, colw), nc = def.empty.length;
const r = rng(0xEC00 + LISTS.indexOf(name) * 10 + colw);
const out = { list: name, colw, record, calib: {}, want: {}, pairs: [] };
const all = new Set();
for (let k = 0; k < 3; k++) {
  const m = METRICS[k];
  const order = Array.from({ length: nc * 256 }, (_, i) => i).sort((i, j) => D.get(k, j >> 8, j & 255)[0] - D.get(k, i >> 8, i & 255)[0] || i - j);
  const gaps = [];
  for (let t = 0; t < NCAL; t++) {
    const i = order[r.int(0, 2999)], c = i >> 8, a = i & 255, [cx, cy] = def.empty[c];
    let mx = -1;
    for (let fy = 0; fy < 256; fy++) for (let fx = 0; fx < 256; fx++) { const v = dot(W[m], feat({ x: cx * 256 + fx, y: cy * 256 + fy, a }, f)); if (v > mx) mx = v; }
    gaps.push(Math.round(mx - D.get(k, c, a)[0]));
  }
  gaps.sort((u, v) => u - v);
  const margin = Math.round(1.5 * gaps[gaps.length - 1]) + 150, th = record[m] - margin;
  const want = order.filter((i) => D.get(k, i >> 8, i & 255)[0] >= th);
  out.calib[m] = { gaps: { min: gaps[0], median: gaps[gaps.length >> 1], p90: gaps[Math.floor(gaps.length * 0.9)], max: gaps[gaps.length - 1] }, margin, threshold: th,
    above: want.length, kept: Math.min(want.length, CAP), gridBest: D.get(k, order[0] >> 8, order[0] & 255)[0] };
  out.want[m] = want.slice(0, CAP).map((i) => `${i >> 8}/${i & 255}`);
  for (const s of out.want[m]) all.add(s);
  console.log(`cand ${name} ${colw} ${m}: record ${record[m]}, grid best ${out.calib[m].gridBest}, gap ${JSON.stringify(out.calib[m].gaps)}, ${want.length} pairs above ${th} (kept ${out.calib[m].kept})`);
}
out.pairs = [...all].map((s) => s.split('/').map(Number));
writeFileSync(join(BUILD, `cand-${name}-${colw}.json`), JSON.stringify(out));
