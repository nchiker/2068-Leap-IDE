"use strict";
// E0 review: is e0's cold state (amendment 1) an upper bound of every warm frame, and is it reachable?  For seeded random pairs
// (previous pose, pose) on each list and colw: T(pose after previous, warm) <= T(pose, cold), and equal whenever the previous frame leaves
// no multiply routine the pose can reuse and its last ray's quadrant differs from the pose's first ray's.
//   node check-cold.mjs
import { mapDef, machine, rng, LISTS, R, e0Poses } from './rlib.mjs';

let bad = 0;
for (const name of LISTS) for (const colw of [4, 2]) {
  const def = mapDef(name), M = machine(def, colw), r = rng(0xEB00 + LISTS.indexOf(name) * 10 + colw), N = 128 / colw;
  const rand = () => { const [cx, cy] = def.empty[r.int(0, def.empty.length - 1)]; return { x: cx * 256 + r.int(0, 255), y: cy * 256 + r.int(0, 255), a: r.int(0, 255) }; };
  const quad = (p, j) => { const s = R.frameSetup(p, N); const rdx = R.s16(s.rdx + j * s.stx), rdy = R.s16(s.rdy + j * s.sty); return (rdx < 0 ? 1 : 0) | (rdy < 0 ? 2 : 0); };
  const ms = (p) => [p.x & 255, -p.x & 255, p.y & 255, -p.y & 255];
  let n = 0, above = 0, eqWhenFresh = 0, fresh = 0, maxGain = 0;
  const fixture = e0Poses().lists[name].poses;
  for (let i = 0; i < 300; i++) {
    const cur = i < 100 ? fixture[i * 4] : rand(), prev = i % 3 ? rand() : { x: (cur.x & 0xFF00) | ((cur.x + r.int(0, 3)) & 255), y: cur.y, a: (cur.a + r.int(-2, 2)) & 255 };
    M.cold(cur); const cold = M.measure(cur).total;
    M.cold(prev); M.measure(prev); const warm = M.measure(cur).total;
    n++;
    if (warm > cold) { above++; bad++; console.log(`FAIL ${name} ${colw}: warm ${warm} > cold ${cold} for ${JSON.stringify(cur)} after ${JSON.stringify(prev)}`); }
    maxGain = Math.max(maxGain, cold - warm);
    const pm = ms(prev), cm = ms(cur);
    if (pm.every((v, k) => v !== cm[k]) && quad(prev, N - 1) !== quad(cur, 0)) { fresh++; if (warm === cold) eqWhenFresh++; else { bad++; console.log(`FAIL ${name} ${colw}: fresh predecessor but warm ${warm} != cold ${cold}`); } }
  }
  console.log(`${name} colw ${colw}: ${n} pairs, warm above cold: ${above}; predecessors that share nothing: ${fresh}, of them warm = cold: ${eqWhenFresh}; largest cold - warm ${maxGain} T`);
}
console.log(bad ? `FAIL: ${bad}` : 'PASS: cold is an upper bound of the warm frames tried, and equals a frame after a predecessor that shares no cache');
process.exit(bad ? 1 : 0);
