"use strict";
// E0 review, step 1: the dense model pass.  For every empty cell x all 256 angles x a 34 x 34 fraction grid (GRID: 1,156 pairs, e0 used
// 6 x 6 = 36), the review's model value of total / cast / draw and the DDA step counts (x, y, both: exact, from the features' own DDA).
// Per (cell, angle) the maximum of each metric and its grid pair.  Shardable by cells.
//   node dense.mjs <list> <colw> [shard nshards]     -> build/dense-<list>-<colw>-<shard>.json
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mapDef, featureFn, dot, NF, weights, GRID, BUILD, DMETRICS } from './rlib.mjs';

const [name, colwArg, shardArg = '0', nArg = '1'] = process.argv.slice(2);
const colw = +colwArg, shard = +shardArg, nsh = +nArg;
const def = mapDef(name), feat = featureFn(def, colw), W = weights(name, colw), f = new Float64Array(NF);
const G = GRID.length, out = { list: name, colw, shard, nsh, cells: [] };
for (let c = shard; c < def.empty.length; c += nsh) {
  const [cx, cy] = def.empty[c], cell = { c, best: DMETRICS.map(() => new Array(256)) };
  for (let a = 0; a < 256; a++) {
    const bv = DMETRICS.map(() => -1), bg = DMETRICS.map(() => 0);
    for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
      feat({ x: cx * 256 + GRID[gx], y: cy * 256 + GRID[gy], a }, f);
      const v = [dot(W.total, f), dot(W.cast, f), dot(W.draw, f), f[22], f[23], f[22] + f[23]];
      for (let k = 0; k < 6; k++) if (v[k] > bv[k]) { bv[k] = v[k]; bg[k] = gy * G + gx; }
    }
    for (let k = 0; k < 6; k++) cell.best[k][a] = [Math.round(bv[k] * 10) / 10, bg[k]];
  }
  out.cells.push(cell);
}
writeFileSync(join(BUILD, `dense-${name}-${colw}-${shard}.json`), JSON.stringify(out));
console.log(`dense ${name} ${colw} shard ${shard}/${nsh}: ${out.cells.length} cells`);
