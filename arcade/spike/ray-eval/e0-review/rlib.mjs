"use strict";
// E0 review: shared code.  Reuses the e0 measuring code (../e0/lib.mjs: the machine, the cold state, the split, the picture check) and the
// e0 feature set (../e0/model.mjs), read-only.  The fit here is the review's own (other seeds, other sample design: random poses AND the
// e0 set's poses, so that the extremes are inside the fitted range).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rng, mapDef, machine, LISTS, isLegal, keyOf, R } from '../e0/lib.mjs';
import { featureFn, fit, dot, NF } from '../e0/model.mjs';
export { rng, mapDef, machine, LISTS, isLegal, keyOf, R, featureFn, dot, NF };

export const HERE = dirname(fileURLToPath(import.meta.url));
export const BUILD = join(HERE, 'build');
mkdirSync(BUILD, { recursive: true });
export const E0 = join(HERE, '..', 'e0');
export const e0Poses = () => JSON.parse(readFileSync(join(E0, 'poses.json'), 'utf8'));
export const e0Report = () => JSON.parse(readFileSync(join(E0, 'search-report.json'), 'utf8'));
/** The fraction grid of the dense pass: 0, 1, 8, 16, ..., 248, 255 (34 values; e0 used 6). */
export const GRID = [...new Set([0, 1, 255, ...Array.from({ length: 32 }, (_, k) => 8 * k)])].sort((a, b) => a - b);
export const METRICS = ['total', 'cast', 'draw'];

/** Exact cold measurement with a cache. */
export function exactFn(M) {
  const seen = new Map();
  const exact = (p) => {
    const k = keyOf(p);
    let e = seen.get(k);
    if (!e) { M.cold(p); const r = M.measure(p); e = { x: p.x, y: p.y, a: p.a, total: r.total, cast: r.cast, draw: r.draw, steps: r.steps }; seen.set(k, e); }
    return e;
  };
  return { exact, seen };
}

/** The dense pass's metrics (dense.mjs) and its shards per (list, colw) (run-dense.mjs). */
export const DMETRICS = ['total', 'cast', 'draw', 'xs', 'ys', 'steps'];
export const SHARDS = { 'm16/4': 2, 'm16/2': 4, 'm32/4': 8, 'm32/2': 16, 'vaults/4': 8, 'vaults/2': 16 };
/** The dense pass of (list, colw), merged: get(k, c, a) -> [model max, grid index]. */
export function dense(name, colw) {
  const n = SHARDS[`${name}/${colw}`], cells = [];
  for (let s = 0; s < n; s++) for (const cell of JSON.parse(readFileSync(join(BUILD, `dense-${name}-${colw}-${s}.json`), 'utf8')).cells) cells[cell.c] = cell.best;
  return { cells, get: (k, c, a) => cells[c][k][a] };
}

/** The review's model weights for (list, colw): fitted to 3,000 seeded random poses plus every pose of the e0 set (400); cached in build/. */
export function weights(name, colw) {
  const file = join(BUILD, `weights-${name}-${colw}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const def = mapDef(name), M = machine(def, colw), feat = featureFn(def, colw), { exact } = exactFn(M);
  const r = rng(0xEE00 + LISTS.indexOf(name) * 10 + colw);
  const rand = () => { const [cx, cy] = def.empty[r.int(0, def.empty.length - 1)]; return { x: cx * 256 + r.int(0, 255), y: cy * 256 + r.int(0, 255), a: r.int(0, 255) }; };
  const poses = [...Array.from({ length: 3000 }, rand), ...e0Poses().lists[name].poses.map(({ x, y, a }) => ({ x, y, a }))];
  const rows = poses.map((p) => Float64Array.from(feat(p, new Float64Array(NF)))), ex = poses.map(exact);
  const W = {};
  for (const k of METRICS) W[k] = Array.from(fit(rows, ex.map((e) => e[k])));
  writeFileSync(file, JSON.stringify(W) + '\n');
  return W;
}
