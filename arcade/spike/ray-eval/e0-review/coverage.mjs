"use strict";
// E0 review: does the e0 set hold the poses that a cast with OTHER cost weights would find worst?  Pure JS (the reference DDA of
// src/tools/raycast-ref.js, exact: steps do not depend on the cast's code).  For each (list, colw): the set's maximum of
//   steps (all DDA steps of the frame), xs / ys (x and y steps), the longest ray, near-axis rays (|component| < 256: v4's slow
//   normalisation, a large delta in any cast), rays whose delta saturates (D >= 65536), quadrant changes across the fan,
// against the dense pass's maximum (34 x 34 fractions x all cells x all angles; a lower bound of the true maximum) for steps / xs / ys.
//   node coverage.mjs        (after the dense passes)  -> prints a table; build/coverage.json
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { R, mapDef, e0Poses, dense, BUILD, GRID, LISTS, DMETRICS } from './rlib.mjs';

/** Frame features of a pose that any exact grid DDA shares. */
export function frameStats(def, pose, colw) {
  const N = 128 / colw, s = R.frameSetup(pose, N), fx = pose.x & 255, fy = pose.y & 255, p0 = (pose.y >> 8) * 32 + (pose.x >> 8);
  let rdx = s.rdx, rdy = s.rdy, xs = 0, ys = 0, longest = 0, slow = 0, big = 0, quads = 0, q0 = -1;
  for (let j = 0; j < N; j++) {
    const ax = R.axisRef(rdx, fx), ay = R.axisRef(rdy, fy);
    for (const v of [rdx, rdy]) if (v && Math.abs(v) < 256) slow++;
    for (const v of [rdx, rdy]) if (v) { let w = Math.min(Math.abs(v), 8191), e = 0; while (w < 2048) { w <<= 1; e++; } if (R.RECIP[w >> 4] * 2 ** e >= 65536) big++; }
    const q = (rdx < 0 ? 1 : 0) | (rdy < 0 ? 2 : 0);
    if (q !== q0) { quads++; q0 = q; }
    let sdx = ax.sd, sdy = ay.sd, ptr = p0, n = 0;
    for (;;) {
      n++;
      if (sdx < sdy) { sdx = R.u16(sdx + ax.step); ptr += ax.neg ? -1 : 1; xs++; } else { sdy = R.u16(sdy + ay.step); ptr += ay.neg ? -32 : 32; ys++; }
      if (def.map[ptr]) break;
    }
    longest = Math.max(longest, n);
    rdx = R.s16(rdx + s.stx); rdy = R.s16(rdy + s.sty);
  }
  return { steps: xs + ys, xs, ys, longest, slow, big, quads };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const fix = e0Poses().lists, out = {};
  console.log('| list | colw | steps: set / dense (set %) | x steps: set / dense | y steps: set / dense | longest ray (set) | near-axis rays (set max) | saturating deltas (set max) |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const name of LISTS) for (const colw of [4, 2]) {
    const def = mapDef(name), S = fix[name].poses.map((p) => ({ p, ...frameStats(def, p, colw) }));
    const D = dense(name, colw), arg = {};
    for (const k of ['steps', 'xs', 'ys']) {
      // the 40 best (cell, angle) pairs of the dense grid, then every one of their 65,536 fraction pairs (exact: steps are the reference's)
      const ki = DMETRICS.indexOf(k), pairs = [];
      for (let c = 0; c < def.empty.length; c++) for (let a = 0; a < 256; a++) pairs.push([D.get(ki, c, a)[0], c, a]);
      pairs.sort((u, v) => v[0] - u[0] || u[1] - v[1] || u[2] - v[2]);
      let best = { v: -1 }, gridBest = pairs[0][0];
      for (const [, c, a] of pairs.slice(0, 40)) {
        const [cx, cy] = def.empty[c];
        for (let fy = 0; fy < 256; fy++) for (let fx = 0; fx < 256; fx++) {
          const p = { x: cx * 256 + fx, y: cy * 256 + fy, a }, v = frameStats(def, p, colw)[k];
          if (v > best.v) best = { v, ...p };
        }
      }
      arg[k] = { ...best, gridBest };
    }
    const mx = (k) => S.reduce((b, s) => (s[k] > b[k] ? s : b));
    const row = { set: Object.fromEntries(['steps', 'xs', 'ys', 'longest', 'slow', 'big', 'quads'].map((k) => [k, { v: mx(k)[k], p: mx(k).p }])), dense: arg };
    out[`${name}/${colw}`] = row;
    const pc = (k) => `${row.set[k].v} / ${arg[k].v} (${(100 * row.set[k].v / arg[k].v).toFixed(1)} %)`;
    console.log(`| ${name} | ${colw} | ${pc('steps')} | ${pc('xs')} | ${pc('ys')} | ${row.set.longest.v} | ${row.set.slow.v} | ${row.set.big.v} |`);
  }
  writeFileSync(join(BUILD, 'coverage.json'), JSON.stringify(out, null, 1) + '\n');
}
