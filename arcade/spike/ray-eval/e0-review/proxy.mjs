"use strict";
// E0 review: would the e0 set judge a cast whose step costs differ from v4's?  Two proxy casts on the review's v4 total model
// (rlib.weights), with only the DDA step weights changed:
//   sym:   x step = y step = 43 T, no page-crossing term (a loop like Doom's spike-h cast: INC L / CP (HL) / JR NZ / ADD IX,DE / JP NC)
//   trans: v4's x and y step weights swapped (x steps dear, y steps cheap: v4 with its map stored column-major)
// For each proxy: its maximum over the e0 set, against its maximum found by a search (the 60 best dense-grid (cell, angle) pairs of each of
// steps, xs, ys and total, every one of their 65,536 fraction pairs, on the proxy).  Model figures only (a ranking question, not a result).
//   node proxy.mjs     -> build/proxy.json
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mapDef, featureFn, dot, NF, weights, BUILD, dense, e0Poses, LISTS, DMETRICS } from './rlib.mjs';

const out = {};
console.log('| list | colw | proxy | e0 set max (pose) | searched max (pose) | set short by |');
console.log('|---|---|---|---|---|---|');
for (const name of LISTS) for (const colw of [4, 2]) {
  const def = mapDef(name), feat = featureFn(def, colw), f = new Float64Array(NF), W = weights(name, colw).total, D = dense(name, colw);
  const P = {
    sym: Float64Array.from(W, (w, i) => (i === 22 || i === 23 ? 43 : i === 24 ? 0 : w)),
    trans: Float64Array.from(W, (w, i) => (i === 22 ? W[23] : i === 23 ? W[22] : w)),
  };
  const pairs = new Set();
  for (const k of ['steps', 'xs', 'ys', 'total']) {
    const ki = DMETRICS.indexOf(k), l = [];
    for (let c = 0; c < def.empty.length; c++) for (let a = 0; a < 256; a++) l.push([D.get(ki, c, a)[0], c, a]);
    l.sort((u, v) => v[0] - u[0] || u[1] - v[1] || u[2] - v[2]);
    for (const [, c, a] of l.slice(0, 60)) pairs.add(c * 256 + a);
  }
  const best = { sym: { v: -1 }, trans: { v: -1 } };
  for (const i of pairs) {
    const c = i >> 8, a = i & 255, [cx, cy] = def.empty[c];
    for (let fy = 0; fy < 256; fy++) for (let fx = 0; fx < 256; fx++) {
      const p = { x: cx * 256 + fx, y: cy * 256 + fy, a };
      feat(p, f);
      for (const k of ['sym', 'trans']) { const v = dot(P[k], f); if (v > best[k].v) best[k] = { v: Math.round(v), ...p }; }
    }
  }
  const row = {};
  for (const k of ['sym', 'trans']) {
    let sb = { v: -1 };
    for (const p of e0Poses().lists[name].poses) { const v = dot(P[k], feat(p, f)); if (v > sb.v) sb = { v: Math.round(v), x: p.x, y: p.y, a: p.a, tag: p.tag }; }
    row[k] = { set: sb, search: best[k], short: best[k].v - sb.v };
    console.log(`| ${name} | ${colw} | ${k} | ${sb.v} (${sb.x}, ${sb.y}, ${sb.a}; ${sb.tag}) | ${best[k].v} (${best[k].x}, ${best[k].y}, ${best[k].a}) | ${best[k].v - sb.v} (${(100 * (best[k].v - sb.v) / best[k].v).toFixed(1)} %) |`);
  }
  out[`${name}/${colw}`] = row;
}
writeFileSync(join(BUILD, 'proxy.json'), JSON.stringify(out, null, 1) + '\n');
