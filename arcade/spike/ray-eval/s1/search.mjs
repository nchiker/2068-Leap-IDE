"use strict";
// search.mjs -- S1 CONTRACT (b): a worst-pose search for the NEW cast (its worst poses may differ from v4's), exact S1 T only.
// A shorter form of E0's search (no cost model): per (list, colw), exact cold T of the E0 set and of 2,000 seeded random poses (1 in 4
// with a fraction 0, 1 or 255), then E0's hill climb (e0/climb.mjs: position, diagonal and angle steps of several sizes, then line
// searches over all x fractions, y fractions, angles and empty cells) on `total` from the 12 best distinct poses.  Every pose it ends on is
// then measured on v4 as well.  Not a proven worst; the E0 search (model pass over every cell x fractions x angles) was not repeated.
//   node search.mjs [list colw ...]           default: all six; -> build/search-s1.json (merged with earlier runs)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildVariant } from './variants.mjs';
import { HERE, BUILD } from './tree.mjs';

const args = process.argv.slice(2);
const jobs = [];
for (let i = 0; i < args.length; i += 2) jobs.push([args[i], +args[i + 1]]);
if (!jobs.length) for (const l of ['m16', 'm32', 'vaults']) for (const c of [4, 2]) jobs.push([l, c]);
const E0 = JSON.parse(readFileSync(join(HERE, '../e0/poses.json'), 'utf8')).lists;
const t = buildVariant('s1');
const L = await import(pathToFileURL(join(t.out, 'arcade/spike/ray-eval/e0/lib.mjs')).href);
const CL = await import(pathToFileURL(join(t.out, 'arcade/spike/ray-eval/e0/climb.mjs')).href);
const V4 = await import(pathToFileURL(join(HERE, '../e0/lib.mjs')).href);
const outFile = join(BUILD, 'search-s1.json');
const out = existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) : {};
for (const [name, colw] of jobs) {
  const t0 = Date.now(), def = L.mapDef(name), M = L.machine(def, colw), s = CL.searcher(def, M), r = L.rng(0x51E0 + colw * 3 + name.length);
  for (const p of E0[name].poses) s.exact(p);
  for (let i = 0; i < 2000; i++) { const p = s.randomPose(r); if (i % 4 === 1) p.x = (p.x & 0xFF00) | r.pick([0, 1, 255]); if (i % 4 === 2) p.y = (p.y & 0xFF00) | r.pick([0, 1, 255]); s.exact(p); }
  const e0Worst = Math.max(...E0[name].poses.map((p) => s.exact(p).total)), before = s.ranked('total')[0].total;
  const starts = s.distinct(s.ranked('total'), 12, 24);
  const ends = starts.map((st) => s.climb(st, 'total'));
  const best = s.ranked('total')[0];
  const MV = V4.machine(V4.mapDef(name), colw);
  const v4of = (p) => { MV.cold(p); return MV.measure(p).total; };
  const top = s.distinct(s.ranked('total'), 10, 8).map((p) => ({ x: p.x, y: p.y, a: p.a, s1: p.total, v4: v4of(p) }));
  out[`${name}/${colw}`] = { e0Worst, beforeClimb: before, best: { x: best.x, y: best.y, a: best.a, s1: best.total, v4: v4of(best) }, climbEnds: ends.map((e) => e.total), exactPoses: s.seen.size, top };
  writeFileSync(outFile, JSON.stringify(out, null, 1) + '\n');
  console.log(`${name}/${colw}: S1 worst on the E0 set ${e0Worst}; before climbing ${before}; after ${best.total} at (${best.x}, ${best.y}, ${best.a}) (v4 there ${out[`${name}/${colw}`].best.v4}); ${s.seen.size} poses exact, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
