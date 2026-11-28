"use strict";
// E0 review: the tail of the grid gap, the one thing that could hide a pose from the sweeps.  For 300 seeded (cell, angle) pairs drawn from
// the 20,000 best dense-grid values of `total` that the sweep did NOT take (below its threshold): the model's full 65,536-pair maximum.
// If none of them comes within 400 T of the record, the candidate threshold held on this sample.
//   node gapstudy.mjs <list> <colw>     -> build/gap-<list>-<colw>.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mapDef, featureFn, dot, NF, weights, BUILD, dense, rng, LISTS } from './rlib.mjs';

const [name, colwArg] = process.argv.slice(2);
const colw = +colwArg, def = mapDef(name), W = weights(name, colw), feat = featureFn(def, colw), f = new Float64Array(NF);
const C = JSON.parse(readFileSync(join(BUILD, `cand-${name}-${colw}.json`), 'utf8')), D = dense(name, colw), nc = def.empty.length;
const taken = new Set(C.want.total), th = C.calib.total.threshold, rec = C.record.total;
const order = Array.from({ length: nc * 256 }, (_, i) => i).sort((i, j) => D.get(0, j >> 8, j & 255)[0] - D.get(0, i >> 8, i & 255)[0] || i - j)
  .filter((i) => !taken.has(`${i >> 8}/${i & 255}`)).slice(0, 20000);
const r = rng(0xE600 + LISTS.indexOf(name) * 10 + colw), rows = [];
for (let t = 0; t < 300; t++) {
  const i = order[t < 100 ? t : r.int(100, order.length - 1)], c = i >> 8, a = i & 255, [cx, cy] = def.empty[c];
  let mx = -1;
  for (let fy = 0; fy < 256; fy++) for (let fx = 0; fx < 256; fx++) { const v = dot(W.total, feat({ x: cx * 256 + fx, y: cy * 256 + fy, a }, f)); if (v > mx) mx = v; }
  rows.push({ c, a, grid: D.get(0, c, a)[0], full: Math.round(mx), gap: Math.round(mx - D.get(0, c, a)[0]) });
}
const gaps = rows.map((x) => x.gap).sort((u, v) => u - v), best = rows.reduce((b, x) => (x.full > b.full ? x : b));
const out = { list: name, colw, record: rec, threshold: th, sampled: rows.length, gapMax: gaps[gaps.length - 1], gapP99: gaps[Math.floor(gaps.length * 0.99)], gapMedian: gaps[gaps.length >> 1],
  bestFull: best, within400: rows.filter((x) => x.full >= rec - 400).length };
writeFileSync(join(BUILD, `gap-${name}-${colw}.json`), JSON.stringify({ ...out, rows }) + '\n');
console.log(`gap ${name} ${colw}: ${rows.length} pairs below the threshold ${th} (100 nearest it, 200 of the next 20,000): gap median ${out.gapMedian}, p99 ${out.gapP99}, max ${out.gapMax}; best full model value ${best.full} (record ${rec}); within 400 T of the record: ${out.within400}`);
