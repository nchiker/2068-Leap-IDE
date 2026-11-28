"use strict";
// E0 review, an independent second method: simulated annealing on EXACT cold T (no model, no grid, random starts; downhill moves are
// accepted with probability exp(-loss / temperature), so it can leave a local maximum, which e0's hill climb cannot).
//   node anneal.mjs <list> <colw> <metric> <chain> [steps]   -> build/anneal-<list>-<colw>-<metric>-<chain>.json
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mapDef, machine, exactFn, isLegal, rng, LISTS, METRICS, BUILD } from './rlib.mjs';

const [name, colwArg, metric, chainArg, stepsArg = '30000'] = process.argv.slice(2);
const colw = +colwArg, chain = +chainArg, NSTEP = +stepsArg;
if (!METRICS.includes(metric)) throw new Error('metric: total | cast | draw');
const def = mapDef(name), M = machine(def, colw), { exact } = exactFn(M);
const r = rng(0xEA00 + LISTS.indexOf(name) * 1000 + colw * 100 + METRICS.indexOf(metric) * 10 + chain);
const randomPose = () => { const [cx, cy] = def.empty[r.int(0, def.empty.length - 1)]; return { x: cx * 256 + r.int(0, 255), y: cy * 256 + r.int(0, 255), a: r.int(0, 255) }; };
function move(p) {
  for (;;) {
    let { x, y, a } = p;
    const k = r.int(0, 9), d = () => r.pick([-1, 1]) * (1 << r.int(0, 8));
    if (k <= 2) x += d();
    else if (k <= 5) y += d();
    else if (k <= 7) a = (a + r.pick([-1, 1]) * (1 << r.int(0, 3))) & 255;
    else if (k === 8) { x += d(); y += d(); }
    else { x = (x & 0xFF00) | r.int(0, 255); y = (y & 0xFF00) | r.int(0, 255); }
    const q = { x, y, a };
    if (isLegal(def, q)) return q;
  }
}
const T0 = metric === 'draw' ? 300 : 3000, T1 = 5;
let cur = exact(randomPose()), best = cur;
for (let i = 0; i < NSTEP; i++) {
  const T = T0 * (T1 / T0) ** (i / NSTEP), q = exact(move(cur)), d = q[metric] - cur[metric];
  if (d >= 0 || r.next() < Math.exp(d / T)) cur = q;
  if (cur[metric] > best[metric]) best = cur;
}
writeFileSync(join(BUILD, `anneal-${name}-${colw}-${metric}-${chain}.json`), JSON.stringify({ list: name, colw, metric, chain, steps: NSTEP, best }) + '\n');
console.log(`anneal ${name} ${colw} ${metric} chain ${chain}: best ${best[metric]} at (${best.x}, ${best.y}, ${best.a})`);
