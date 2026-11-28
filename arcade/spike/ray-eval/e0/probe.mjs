"use strict";
// E0: second pass, a test of what search.mjs missed: iterated local search.  From the best distinct poses of search.mjs, a random kick
// (new fraction(s), a few angle steps, a neighbouring cell), then the same hill climb on exact T; an end value that beats the walker's
// pose replaces it.  Seeded differently from search.mjs.
//   node probe.mjs <list> <colw>      (after search.mjs)  -> build/probe-<list>-<colw>.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rng, HERE, LISTS, mapDef, machine, isLegal } from './lib.mjs';
import { searcher, METRICS, strip } from './climb.mjs';

const N_WALKERS = 6, N_KICKS = 25;              // per metric: N_WALKERS walkers x N_KICKS kicks
const [name, colwArg] = process.argv.slice(2);
const colw = +colwArg, def = mapDef(name), M = machine(def, colw);
const S = JSON.parse(readFileSync(join(HERE, 'build', `search-${name}-${colw}.json`), 'utf8'));
const { seen, exact, ranked, distinct, climb } = searcher(def, M);
const r = rng(0xE300 + LISTS.indexOf(name) * 10 + colw);
const t0 = Date.now(), log = (s) => console.log(`[probe ${name} colw ${colw} ${((Date.now() - t0) / 1000).toFixed(0)} s] ${s}`);

function kick(p) {
  for (;;) {
    let { x, y, a } = p;
    const what = r.int(0, 4);
    if (what === 0 || what === 3) x = (x & 0xFF00) | r.int(0, 255);
    if (what === 1 || what === 3) y = (y & 0xFF00) | r.int(0, 255);
    if (what === 2 || what === 3) a = (a + r.pick([-1, 1]) * r.int(2, 24)) & 255;
    if (what === 4) { x += 256 * r.int(-2, 2); y += 256 * r.int(-2, 2); a = (a + r.int(-4, 4)) & 255; }
    const q = { x, y, a };
    if (isLegal(def, q) && (x !== p.x || y !== p.y || a !== p.a)) return q;
  }
}
const out = {};
for (const metric of METRICS) {
  for (const p of S.top[metric]) exact(p);
  const walkers = distinct(ranked(metric), N_WALKERS, 24);
  for (let w = 0; w < walkers.length; w++) {
    for (let k = 0; k < N_KICKS; k++) { const e = climb(exact(kick(walkers[w])), metric); if (e[metric] > walkers[w][metric]) walkers[w] = e; }
  }
  const best = ranked(metric)[0];
  out[metric] = { search: S.best[metric][metric], probe: best[metric], best: strip(best), walkerEnds: walkers.map((p) => p[metric]), top: distinct(ranked(metric), 8).map(strip) };
  log(`${metric}: search ${S.best[metric][metric]}, probe ${best[metric]} (${best[metric] - S.best[metric][metric] >= 0 ? '+' : ''}${best[metric] - S.best[metric][metric]}) at (${best.x}, ${best.y}, ${best.a}); walkers end ${walkers.map((p) => p[metric]).join(' ')}`);
}
writeFileSync(join(HERE, 'build', `probe-${name}-${colw}.json`), JSON.stringify({ list: name, colw, walkers: N_WALKERS, kicks: N_KICKS, exactPoses: seen.size, metrics: out }, null, 1) + '\n');
