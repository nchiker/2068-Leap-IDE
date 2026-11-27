"use strict";
// E0: re-runs the pose set (poses.json) on runtime v4 and prints ray_render per list and colw with the split by program counter.
// CONTRACT.md section 5; exits 1 when a check fails.
//   node perf.mjs               everything (about a minute); also writes build/perf.json
//   node perf.mjs --self-test   shows that the picture check fails on two seeded faults
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { R, rng, HERE, LISTS, COLWS, N_POSES, SUBS, mapDef, machine, isLegal, keyOf } from './lib.mjs';

const FIX = JSON.parse(readFileSync(join(HERE, 'poses.json'), 'utf8')).lists;
const fmt = (v) => Math.round(v).toLocaleString('en-US');
const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const maxOf = (a) => a.reduce((s, v) => Math.max(s, v), -Infinity);
const show = (p) => `(${p.x}, ${p.y}, ${p.a}) = (${(p.x / 256).toFixed(3)}, ${(p.y / 256).toFixed(3)}, angle ${p.a})`;
let failed = 0;
const fail = (s) => { failed++; console.log('FAIL  ' + s); };

if (process.argv.includes('--self-test')) {
  const def = mapDef('m16'), M = machine(def, 4), p = R.spikePoses(16)[2], r = rng(1);
  const run = () => { M.cold(p); return M.checkPicture(p, 0, r, () => M.measure(p, 0)).bad; };
  if (run().length) fail('the unchanged machine does not match');
  // (the pattern fault clears every pattern byte of both positions, so that the drawn walls cannot miss it)
  for (const [what, addr, n, v] of [['the machine\'s pattern bytes cleared', M.S.RAY_PATM, 32, 0], ['the viewer\'s east neighbour made a wall on the machine', M.S.MAP_RAM + (p.y >> 8) * 32 + (p.x >> 8) + 1, 1, 2]]) {
    const saved = M.m.ram.slice(addr, addr + n);
    M.m.ram.fill(v, addr, addr + n);
    const bad = run();
    M.m.ram.set(saved, addr);
    if (!bad.length) fail(`${what}: NOT detected`);
    else console.log(`PASS  ${what}: detected (${bad.join(' | ')})`);
  }
  if (run().length) fail('the restored machine does not match');
  process.exit(failed ? 1 : 0);
}

const results = {}, mismatches = [];
console.log('E0: ray_render on the pose set, walls only, cold multiply / quadrant caches (TSRun T-states, interrupts off, no contention)\n');
for (const name of LISTS) for (const colw of COLWS) {
  const def = mapDef(name), L = FIX[name];
  if (L.cellsSha !== def.sha) fail(`${name}: the map changed since the fixture was made`);
  if (L.poses.length !== N_POSES || new Set(L.poses.map(keyOf)).size !== N_POSES || !L.poses.every((p) => isLegal(def, p))) fail(`${name}: the fixture is not ${N_POSES} unique legal poses`);
  const M = machine(def, colw), N = M.N, r = rng(0xE200 + colw);
  const rows = L.poses.map((p, k) => {
    M.cold(p);
    const { bad, cast, result } = M.checkPicture(p, k & 1, r, () => M.measure(p, k & 1));
    if (bad.length) mismatches.push({ name, colw, p, bad });
    if (result.steps !== cast.steps) fail(`${name} colw ${colw} ${show(p)}: the machine made ${result.steps} DDA steps, the reference ${cast.steps}`);
    return { p, ...result, maxRaySteps: cast.maxSteps };
  });
  // the independent second measurement: a fresh machine, callRoutine, the other display file, the poses in reverse order
  const M2 = machine(def, colw);
  for (let k = rows.length - 1; k >= 0; k--) {
    const row = rows[k];
    M2.cold(row.p);
    const t = R.renderAt(M2.m, M2.S, row.p, (k & 1) ^ 1).t, sum = row.setup + row.cast + row.draw + row.other;
    if (t !== sum || t !== row.total) fail(`${name} colw ${colw} ${show(row.p)}: split sum ${sum}, profiled ${row.total}, callRoutine ${t}`);
  }
  results[`${name}/${colw}`] = { rows, N };
}

console.log('1. Total and split per list and colw (400 poses each; every column is its own worst / mean)');
console.log('| list | colw | total worst / mean | setup worst / mean | cast worst / mean | wall draw worst / mean | other | cast per ray, mean | DDA steps per ray: mean / worst frame / longest ray |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (const [key, { rows, N }] of Object.entries(results)) {
  const [name, colw] = key.split('/'), c = (k) => `${fmt(maxOf(rows.map((x) => x[k])))} / ${fmt(avg(rows.map((x) => x[k])))}`;
  console.log(`| ${name} | ${colw} | ${c('total')} | ${c('setup')} | ${c('cast')} | ${c('draw')} | ${fmt(rows[0].other)} | ${fmt(avg(rows.map((x) => x.cast)) / N)} | ${(avg(rows.map((x) => x.steps)) / N).toFixed(1)} / ${(maxOf(rows.map((x) => x.steps)) / N).toFixed(1)} / ${maxOf(rows.map((x) => x.maxRaySteps))} |`);
}

console.log('\n2. The worst pose of each metric, with its own split');
console.log('| list | colw | worst by | pose (x, y, angle) | tag | total | setup | cast | wall draw | DDA steps per ray |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
const worstOf = (rows, k) => rows.reduce((b, x) => (x[k] > b[k] ? x : b));
for (const [key, { rows, N }] of Object.entries(results)) for (const metric of ['total', 'cast', 'draw']) {
  const [name, colw] = key.split('/'), w = worstOf(rows, metric);
  console.log(`| ${name} | ${colw} | ${metric} | ${show(w.p)} | ${w.p.tag} | ${fmt(w.total)} | ${fmt(w.setup)} | ${fmt(w.cast)} | ${fmt(w.draw)} | ${(w.steps / N).toFixed(1)} |`);
}

console.log('\n3. The finer split of the worst-total pose (and the mean of the list)');
console.log(`| list | colw | | ${SUBS.join(' | ')} |`);
console.log(`|---|---|---|${SUBS.map(() => '---').join('|')}|`);
for (const [key, { rows }] of Object.entries(results)) {
  const [name, colw] = key.split('/'), w = worstOf(rows, 'total');
  console.log(`| ${name} | ${colw} | worst | ${SUBS.map((s) => fmt(w.sub[s])).join(' | ')} |`);
  console.log(`| ${name} | ${colw} | mean | ${SUBS.map((s) => fmt(avg(rows.map((x) => x.sub[s])))).join(' | ')} |`);
}

console.log('\n4. Worst total by part of the set (cold)');
console.log('| list | colw | spike16 | hand | random | worst (searched) | set worst above the cold 16-pose worst |');
console.log('|---|---|---|---|---|---|---|');
for (const [key, { rows }] of Object.entries(results)) {
  const [name, colw] = key.split('/'), of = (t) => rows.filter((x) => x.p.tag === t).map((x) => x.total);
  const s = of('spike16'), all = maxOf(rows.map((x) => x.total));
  if (s.length && all < maxOf(s)) fail(`${key}: the set's worst is below the 16-pose worst`);
  console.log(`| ${name} | ${colw} | ${s.length ? fmt(maxOf(s)) : '-'} | ${fmt(maxOf(of('hand')))} | ${fmt(maxOf(of('random')))} | ${fmt(maxOf(of('worst')))} | ${s.length ? `+${fmt(all - maxOf(s))} (+${(100 * all / maxOf(s) - 100).toFixed(1)} %)` : '-'} |`);
}

// ---- the 16 spike poses as m8-runtime-perf.mjs runs them, against ARCADE_RAY_BASELINE.md section 1 -----------------------------
const BASE = { // totalWorst, totalMean, setupMean, castWorst, castMean, drawWorst, drawMean, castPerRay, steps
  '4/16': [128505, 115318, 4013, 85467, 72139, 40244, 38904, 2254, 5.1], '4/32': [153625, 125645, 3339, 109136, 83460, 40088, 38583, 2608, 8.9],
  '2/16': [219850, 195401, 4035, 169292, 144248, 50445, 46856, 2254, 5.1], '2/32': [266248, 215984, 3361, 214868, 166727, 47712, 45633, 2605, 8.9],
};
const COLS = ['total worst', 'total mean', 'setup mean', 'cast worst', 'cast mean', 'draw worst', 'draw mean', 'cast per ray', 'steps per ray'];
console.log('\n5. The 16 spikePoses run warm, as m8-runtime-perf.mjs does, against ARCADE_RAY_BASELINE.md section 1 (here / difference)');
console.log(`| colw, map | ${COLS.join(' | ')} |`);
console.log(`|---|${COLS.map(() => '---').join('|')}|`);
const warm = {};
let differences = 0;
for (const colw of COLWS) for (const n of [16, 32]) {
  const def = mapDef(`m${n}`), A = machine(def, colw), B = machine(def, colw), N = A.N;
  const rows = R.spikePoses(n).map((p, k) => {
    const x = A.measure(p, k & 1), t = R.renderAt(B.m, B.S, p, k & 1).t;
    if (t !== x.total) fail(`warm ${colw}/${n} pose ${k}: profiled ${x.total}, renderAt ${t}`);
    return x;
  });
  const col = (k) => rows.map((x) => x[k]);
  const got = [maxOf(col('total')), avg(col('total')), avg(col('setup')), maxOf(col('cast')), avg(col('cast')), maxOf(col('draw')), avg(col('draw')), avg(col('cast')) / N, +(avg(col('steps')) / N).toFixed(1)];
  warm[`${colw}/${n}`] = got;
  console.log(`| ${colw}, ${n}x${n} | ${got.map((v, i) => { const d = i === 8 ? +(v - BASE[`${colw}/${n}`][i]).toFixed(1) : Math.round(v) - BASE[`${colw}/${n}`][i]; if (d) differences++; return `${i === 8 ? v : fmt(v)} / ${d > 0 ? '+' : ''}${d}`; }).join(' | ')} |`);
}
console.log(differences ? `${differences} figures differ from the baseline table (see the table above)` : 'every figure equals the baseline table');

console.log('\n6. Picture check: window bytes (pre-filled with garbage), the ray arrays, nothing else changed');
if (mismatches.length) {
  fail(`${mismatches.length} (list, colw, pose) cases differ from the JS reference:`);
  for (const m of mismatches) console.log(`      ${m.name} colw ${m.colw} ${show(m.p)}: ${m.bad.join(' | ')}`);
} else console.log(`all ${LISTS.length * COLWS.length * N_POSES} renders equal the JS reference`);

mkdirSync(join(HERE, 'build'), { recursive: true });
writeFileSync(join(HERE, 'build', 'perf.json'), JSON.stringify({ warm, mismatches, results: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.rows])) }) + '\n');
console.log(failed ? `\nFAIL: ${failed} checks failed` : '\nPASS: pictures, DDA steps, split sums (against an independent callRoutine) and the fixture checks all hold');
process.exit(failed ? 1 : 0);
