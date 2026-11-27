"use strict";
// E0: the worst-pose search of one (list, colw).  CONTRACT.md section 3.  Deterministic.
//   node search.mjs <m16|m32|vaults> <4|2>      -> build/search-<list>-<colw>.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { R, rng, HERE, LISTS, mapDef, machine, isLegal, keyOf } from './lib.mjs';
import { featureFn, fit, dot, NF } from './model.mjs';
import { handPoses } from './hand.mjs';
import { searcher, METRICS, strip } from './climb.mjs';

const GRID = [0, 1, 64, 128, 171, 255];
const N_FIT = 4000, N_HOLD = 1500, N_RANDOM = 6000, N_CAND = 700, N_REFINE = 3000, N_STARTS = 40, N_KEEP = 80;

const [name, colwArg] = process.argv.slice(2);
const colw = +colwArg;
if (!LISTS.includes(name) || (colw !== 4 && colw !== 2)) throw new Error('usage: node search.mjs <m16|m32|vaults> <4|2>');
const def = mapDef(name), M = machine(def, colw), feat = featureFn(def, colw);
const seed = 0xE000 + LISTS.indexOf(name) * 10 + colw;
const t0 = Date.now(), log = (s) => console.log(`[${name} colw ${colw} ${((Date.now() - t0) / 1000).toFixed(0)} s] ${s}`);

const { seen, exact, ranked, distinct, randomPose, climb } = searcher(def, M);

// ---- 1. the model: fitted to exact samples, its error on an independent sample -------------------------------------------------
const rFit = rng(seed), sample = (n) => Array.from({ length: n }, () => { const p = randomPose(rFit); return { p, e: exact(p), f: Float64Array.from(feat(p, new Float64Array(NF))) }; });
const train = sample(N_FIT), hold = sample(N_HOLD);
const W = {}, modelError = {};
for (const metric of METRICS) {
  W[metric] = fit(train.map((s) => s.f), train.map((s) => s.e[metric]));
  const err = hold.map((s) => s.e[metric] - dot(W[metric], s.f)).sort((a, b) => a - b);
  modelError[metric] = { min: Math.round(err[0]), max: Math.round(err[err.length - 1]), meanAbs: Math.round(err.reduce((s, v) => s + Math.abs(v), 0) / err.length) };
  log(`model ${metric}: error on ${N_HOLD} other poses: mean |e| ${modelError[metric].meanAbs}, exact - model in ${modelError[metric].min} .. ${modelError[metric].max}`);
}
// the model pass: every empty cell x GRID x GRID x 256 angles; per metric the best model value of each (cell, angle)
const nc = def.empty.length, best = METRICS.map(() => new Float64Array(nc * 256).fill(-1)), bestF = METRICS.map(() => new Uint8Array(nc * 256));
const f = new Float64Array(NF);
for (let c = 0; c < nc; c++) {
  const [cx, cy] = def.empty[c];
  for (let gy = 0; gy < GRID.length; gy++) for (let gx = 0; gx < GRID.length; gx++) for (let a = 0; a < 256; a++) {
    feat({ x: cx * 256 + GRID[gx], y: cy * 256 + GRID[gy], a }, f);
    for (let k = 0; k < 3; k++) { const v = dot(W[METRICS[k]], f), i = c * 256 + a; if (v > best[k][i]) { best[k][i] = v; bestF[k][i] = gy * GRID.length + gx; } }
  }
}
const modelPoses = nc * GRID.length * GRID.length * 256;
log(`model pass over ${modelPoses} poses`);

/** Refine the fractions on the MODEL for the best N_REFINE (cell, angle) pairs of the grid pass (all 256 x fractions, then all 256 y
 *  fractions, until the model value stops rising).  -> candidate poses, best model value first. */
function refine(k) {
  const w = W[METRICS[k]];
  const idx = Array.from({ length: nc * 256 }, (_, i) => i).sort((i, j) => best[k][j] - best[k][i] || i - j).slice(0, N_REFINE);
  const out = idx.map((i) => {
    const g = bestF[k][i], [cx, cy] = def.empty[i >> 8];
    const p = { x: cx * 256 + GRID[g % GRID.length], y: cy * 256 + GRID[Math.floor(g / GRID.length)], a: i & 255 };
    let v = best[k][i];
    for (let up = true; up;) {
      up = false;
      for (const axis of ['x', 'y']) {
        const base = p[axis] & 0xFF00; let bp = p[axis];
        for (let fr = 0; fr < 256; fr++) { p[axis] = base | fr; const u = dot(w, feat(p, f)); if (u > v + 1e-9) { v = u; bp = base | fr; up = true; } }
        p[axis] = bp;
      }
    }
    return { p, v };
  });
  return out.sort((u, v) => v.v - u.v || keyOf(u.p) - keyOf(v.p));
}

// ---- 2. exact: the candidates, the hand poses, the 16 spike poses, random poses ------------------------------------------------
for (let k = 0; k < 3; k++) {
  const idx = Array.from({ length: nc * 256 }, (_, i) => i).sort((i, j) => best[k][j] - best[k][i] || i - j);
  const perCell = new Map(); let taken = 0;
  for (const i of idx) {
    const c = i >> 8, n = perCell.get(c) ?? 0;
    if (n >= 12) continue;                     // not all candidates from a few cells
    perCell.set(c, n + 1);
    const g = bestF[k][i], [cx, cy] = def.empty[c];
    exact({ x: cx * 256 + GRID[g % GRID.length], y: cy * 256 + GRID[Math.floor(g / GRID.length)], a: i & 255 });
    if (++taken === N_CAND) break;
  }
}
const beforeRefine = Object.fromEntries(METRICS.map((k) => [k, ranked(k)[0][k]]));
for (let k = 0; k < 3; k++) for (const c of refine(k).slice(0, N_CAND)) exact(c.p);
log(`model refinement of the fractions (${N_REFINE} (cell, angle) pairs a metric): ${METRICS.map((k) => `${k} ${beforeRefine[k]} -> ${ranked(k)[0][k]}`).join(', ')}`);
for (const p of handPoses(def)) exact(p);
const spikeCold = name === 'vaults' ? null : Math.max(...R.spikePoses(def.w).map((p) => exact(p).total));
const rRand = rng(seed + 100);
for (let i = 0; i < N_RANDOM; i++) {
  const p = randomPose(rRand);
  if (i % 4 === 1) p.x = (p.x & 0xFF00) | rRand.pick([0, 1, 255]);
  if (i % 4 === 2) p.y = (p.y & 0xFF00) | rRand.pick([0, 1, 255]);
  exact(p);
}
const beforeClimb = Object.fromEntries(METRICS.map((k) => [k, ranked(k)[0][k]]));
log(`before climbing (${seen.size} exact): ${METRICS.map((k) => `${k} ${beforeClimb[k]}`).join(', ')}`);

// ---- 3. hill climbing on exact T (climb.mjs) ------------------------------------------------------------------------------------
const climbs = {};
for (const metric of METRICS) {
  const starts = distinct(ranked(metric), N_STARTS, 24);
  climbs[metric] = starts.map((s) => { const e = climb(s, metric); return { from: s[metric], to: e[metric], x: e.x, y: e.y, a: e.a }; });
  const top = Math.max(...climbs[metric].map((c) => c.to));
  log(`climb ${metric}: ${starts.length} starts, best ${top}, reached by ${climbs[metric].filter((c) => c.to === top).length}; end values ${climbs[metric].map((c) => c.to).join(' ')}`);
}
const afterClimb = Object.fromEntries(METRICS.map((k) => [k, ranked(k)[0][k]]));
// ---- 4. both fractions exhaustively around the best pose of each metric, then climb again ------------------------------------------
for (const metric of METRICS) {
  let cur = ranked(metric)[0];
  for (;;) {
    const cx = cur.x & 0xFF00, cy = cur.y & 0xFF00, a = cur.a;
    let b = cur;
    for (let fy = 0; fy < 256; fy++) for (let fx = 0; fx < 256; fx++) { const e = exact({ x: cx + fx, y: cy + fy, a }); if (e[metric] > b[metric]) b = e; }
    if (b === cur) break;
    log(`2-D fraction sweep ${metric}: ${cur[metric]} -> ${b[metric]}`);
    cur = climb(b, metric);
  }
}
const bests = Object.fromEntries(METRICS.map((k) => [k, ranked(k)[0]]));
log(`done, ${seen.size} poses measured exactly: ${METRICS.map((k) => `${k} ${bests[k][k]} at (${bests[k].x}, ${bests[k].y}, ${bests[k].a})`).join('; ')}`);

mkdirSync(join(HERE, 'build'), { recursive: true });
writeFileSync(join(HERE, 'build', `search-${name}-${colw}.json`), JSON.stringify({
  list: name, colw, seed, modelPoses, exactPoses: seen.size, modelError, spikeCold, beforeClimb, afterClimb,
  best: Object.fromEntries(METRICS.map((k) => [k, strip(bests[k])])),
  climbs,
  top: Object.fromEntries(METRICS.map((k) => [k, distinct(ranked(k), N_KEEP).map(strip)])),
}, null, 1) + '\n');
