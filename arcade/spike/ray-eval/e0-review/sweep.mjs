"use strict";
// E0 review, step 2: full fraction sweeps on the model, pruned by bounds, verified exactly.
//   node sweep.mjs <list> <colw> [shard nshards]   (after dense.mjs)  -> build/sweep-<list>-<colw>-<shard>.json
// 1. The record R of each metric: the e0 fixture's worst (exact, measured here).
// 2. Candidates and the margin: cand.mjs (build/cand-<list>-<colw>.json).
// 3. Each candidate (cell, angle) gets a full sweep of all 65,536 fraction pairs on the model; every pair whose model value is at least
//    R - VERIFY (draw: R - 20) is measured exactly on TSRun (cold), at most 600 a metric, and so are the best 8 of each pair.  exact - model is
//    recorded for every exact pose (the model's error where it matters: at the top).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { mapDef, machine, featureFn, dot, NF, weights, BUILD, exactFn, METRICS, isLegal } from './rlib.mjs';

export const VERIFY = 400;                          // exact verification below the record: well beyond the model's error (calib.mjs)
const [name, colwArg, shardArg = '0', nArg = '1'] = process.argv.slice(2);
const colw = +colwArg, shard = +shardArg, nsh = +nArg;
const def = mapDef(name), W = weights(name, colw), feat = featureFn(def, colw), f = new Float64Array(NF);
const C = JSON.parse(readFileSync(join(BUILD, `cand-${name}-${colw}.json`), 'utf8'));   // from cand.mjs: records and the candidate pairs
for (const k of METRICS) C.want[k] = new Set(C.want[k]);
const M = machine(def, colw), { exact } = exactFn(M);
const mine = C.pairs.filter((_, i) => i % nsh === shard);
const out = { list: name, colw, shard, nsh, pairs: mine.length, exactPoses: 0, errors: [], best: {}, above: [] };
const best = Object.fromEntries(METRICS.map((k) => [k, null]));
const t0 = Date.now();
for (const [c, a] of mine) {
  const [cx, cy] = def.empty[c];
  const vals = METRICS.map(() => new Float32Array(65536));
  for (let fy = 0; fy < 256; fy++) for (let fx = 0; fx < 256; fx++) {
    feat({ x: cx * 256 + fx, y: cy * 256 + fy, a }, f);
    for (let k = 0; k < 3; k++) vals[k][fy * 256 + fx] = dot(W[METRICS[k]], f);
  }
  const todo = new Set();
  for (let k = 0; k < 3; k++) {
    if (!C.want[METRICS[k]].has(`${c}/${a}`)) continue;
    // draw: the model is exact (exact - model was 0 on every one of ~1,100 verified draw poses of m32/2, m16/2 and Vaults/2), so only the
    // poses at most 20 T under the record (and the best 8) are measured; total and cast: VERIFY
    const v = vals[k], th = C.record[METRICS[k]] - (METRICS[k] === 'draw' ? 20 : VERIFY);
    const idx = [];
    for (let i = 0; i < 65536; i++) if (v[i] >= th) idx.push(i);
    const top = Array.from({ length: 65536 }, (_, i) => i).sort((i, j) => v[j] - v[i]).slice(0, 8);
    for (const i of [...idx.sort((i, j) => v[j] - v[i]).slice(0, 600), ...top]) todo.add(i);
  }
  for (const i of todo) {
    const p = { x: cx * 256 + (i & 255), y: cy * 256 + (i >> 8), a };
    if (!isLegal(def, p)) continue;
    const e = exact(p);
    out.exactPoses++;
    for (let k = 0; k < 3; k++) {
      const m = METRICS[k];
      if (C.want[m].has(`${c}/${a}`)) out.errors.push([k, Math.round(e[m] - vals[k][i]), e[m] - C.record[m]]);
      if (!best[m] || e[m] > best[m][m]) best[m] = e;
      if (e[m] > C.record[m]) out.above.push({ metric: m, ...e });
    }
  }
}
out.best = best;
out.seconds = Math.round((Date.now() - t0) / 1000);
writeFileSync(join(BUILD, `sweep-${name}-${colw}-${shard}.json`), JSON.stringify(out));
console.log(`sweep ${name} ${colw} shard ${shard}/${nsh}: ${mine.length} pairs, ${out.exactPoses} exact, ${out.seconds} s; best ${METRICS.map((k) => `${k} ${best[k]?.[k]} (record ${C.record[k]})`).join(', ')}; above the record: ${out.above.length}`);
