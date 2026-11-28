"use strict";
// E0 review: how much e0's model-pass grid (fractions 0, 1, 64, 128, 171, 255) under-rates a (cell, angle) against all 65,536 fraction pairs,
// next to the review's 34 x 34 grid.  60 seeded pairs from the 3,000 best dense-grid values of total.  Model values.
//   node gap6.mjs <list> <colw>
import { mapDef, featureFn, dot, NF, weights, dense, rng, LISTS, GRID } from './rlib.mjs';

const E0GRID = [0, 1, 64, 128, 171, 255];
const [name, colwArg] = process.argv.slice(2);
const colw = +colwArg, def = mapDef(name), W = weights(name, colw).total, feat = featureFn(def, colw), f = new Float64Array(NF), D = dense(name, colw);
const order = Array.from({ length: def.empty.length * 256 }, (_, i) => i).sort((i, j) => D.get(0, j >> 8, j & 255)[0] - D.get(0, i >> 8, i & 255)[0] || i - j);
const r = rng(0xE700 + LISTS.indexOf(name) * 10 + colw), g6 = [], g34 = [];
for (let t = 0; t < 60; t++) {
  const i = order[r.int(0, 2999)], a = i & 255, [cx, cy] = def.empty[i >> 8];
  let full = -1, m6 = -1;
  for (let fy = 0; fy < 256; fy++) for (let fx = 0; fx < 256; fx++) {
    const v = dot(W, feat({ x: cx * 256 + fx, y: cy * 256 + fy, a }, f));
    if (v > full) full = v;
    if (E0GRID.includes(fx) && E0GRID.includes(fy) && v > m6) m6 = v;
  }
  g6.push(Math.round(full - m6)); g34.push(Math.round(full - D.get(0, i >> 8, a)[0]));
}
const s = (a) => { a.sort((u, v) => u - v); return `median ${a[30]}, p90 ${a[54]}, max ${a[59]}`; };
console.log(`gap6 ${name} ${colw}: full max - e0 grid (6 x 6): ${s(g6)}; full max - review grid (34 x 34): ${s(g34)}`);
