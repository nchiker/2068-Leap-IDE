"use strict";
// perf.mjs -- S1 CONTRACT (a) 3 first check and (b): v4 and the S1 build on a pose set, cold, every render checked against the reference.
//   node perf.mjs                       the E0 set (e0/poses.json), both builds; writes build/perf-<tag>.json; exit 1 on a failed check
//   node perf.mjs --poses FILE.json     another pose file of the same shape ({ lists: { m16: { poses: [...] }, ... } }), e.g. extra poses
//                                       from the E0 review: it is measured the same way, pose by pose against v4
//   node perf.mjs --variant NAME        an S1 variant of variants.mjs (default: s1)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { HERE, BUILD } from './tree.mjs';
import { buildVariant } from './variants.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const posesFile = arg('--poses', join(HERE, '../e0/poses.json')), vname = arg('--variant', 's1');
const LISTS_IN = JSON.parse(readFileSync(posesFile, 'utf8')).lists;
const fmt = (v) => Math.round(v).toLocaleString('en-US');
const sg = (v) => (v > 0 ? '+' : '') + fmt(v);
const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const maxOf = (a) => a.reduce((s, v) => Math.max(s, v), -Infinity);
let failed = 0;
const fail = (s) => { failed++; console.log('FAIL  ' + s); };

/** Run every pose of every list at both colw on one build (its e0/lib.mjs). */
async function runBuild(libUrl, label) {
  const L = await import(libUrl), out = {};
  for (const name of Object.keys(LISTS_IN)) for (const colw of [4, 2]) {
    const def = L.mapDef(name), M = L.machine(def, colw), r = L.rng(0xE200 + colw), rows = [];
    LISTS_IN[name].poses.forEach((p, k) => {
      if (!L.isLegal(def, p)) fail(`${label} ${name}: illegal pose ${JSON.stringify(p)}`);
      M.cold(p);
      const { bad, cast, result } = M.checkPicture(p, k & 1, r, () => M.measure(p, k & 1));
      if (bad.length) fail(`${label} ${name} colw ${colw} pose ${k} (${p.x}, ${p.y}, ${p.a}): ${bad.join(' | ')}`);
      if (result.steps !== cast.steps) fail(`${label} ${name} colw ${colw} pose ${k}: ${result.steps} DDA steps, reference ${cast.steps}`);
      rows.push({ k, p, total: result.total, setup: result.setup, cast: result.cast, draw: result.draw, other: result.other, sub: result.sub, steps: result.steps });
    });
    out[`${name}/${colw}`] = rows;
  }
  return out;
}

const t0 = Date.now();
const v4 = await runBuild(pathToFileURL(join(HERE, '../e0/lib.mjs')).href, 'v4');
const tree = buildVariant(vname);
const s1 = await runBuild(pathToFileURL(join(tree.out, 'arcade/spike/ray-eval/e0/lib.mjs')).href, vname);
const n = Object.values(s1).reduce((s, r) => s + r.length, 0);
console.log(`S1 perf: variant ${vname}, poses ${posesFile.replace(HERE + '/', '')}, ${n} renders per build, cold, TSRun T (interrupts off, no contention); ${((Date.now() - t0) / 1000).toFixed(0)} s\n`);
console.log('| list | colw | v4 worst / mean | S1 worst / mean | change worst / mean | S1 cast worst / mean | v4 cast / ray | S1 cast / ray | S1 setup mean | S1 draw mean | poses S1 slower |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
const summary = {};
for (const key of Object.keys(s1)) {
  const a = v4[key], b = s1[key], N = 128 / +key.split('/')[1];
  const wa = maxOf(a.map((x) => x.total)), wb = maxOf(b.map((x) => x.total)), ma = avg(a.map((x) => x.total)), mb = avg(b.map((x) => x.total));
  const slower = b.filter((x, i) => x.total > a[i].total).length;
  summary[key] = { v4: { worst: wa, mean: ma }, s1: { worst: wb, mean: mb }, slower };
  console.log(`| ${key.replace('/', ' | ')} | ${fmt(wa)} / ${fmt(ma)} | ${fmt(wb)} / ${fmt(mb)} | ${sg(wb - wa)} / ${sg(mb - ma)} | ${fmt(maxOf(b.map((x) => x.cast)))} / ${fmt(avg(b.map((x) => x.cast)))} | ${fmt(avg(a.map((x) => x.cast)) / N)} | ${fmt(avg(b.map((x) => x.cast)) / N)} | ${fmt(avg(b.map((x) => x.setup)))} | ${fmt(avg(b.map((x) => x.draw)))} | ${slower} |`);
}
console.log('\nFiner split, mean per frame (v4 -> S1):');
const SUBS = Object.keys(s1[Object.keys(s1)[0]][0].sub);
console.log(`| list | colw | ${SUBS.join(' | ')} |`);
console.log(`|---|---|${SUBS.map(() => '---').join('|')}|`);
for (const key of Object.keys(s1)) console.log(`| ${key.replace('/', ' | ')} | ${SUBS.map((s) => `${fmt(avg(v4[key].map((x) => x.sub[s])))} -> ${fmt(avg(s1[key].map((x) => x.sub[s])))}`).join(' | ')} |`);
console.log('\nWorst pose of S1 per list and colw (and v4 on it):');
for (const key of Object.keys(s1)) {
  const b = s1[key], w = b.reduce((x, y) => (y.total > x.total ? y : x));
  console.log(`  ${key}: (${w.p.x}, ${w.p.y}, ${w.p.a}) [${w.p.tag ?? ''}] S1 ${fmt(w.total)}, v4 ${fmt(v4[key][w.k].total)}; v4's worst pose (${v4[key].reduce((x, y) => (y.total > x.total ? y : x)).p.x}, ...) S1 ${fmt(b[v4[key].reduce((x, y, i, A) => (y.total > A[x].total ? i : x), 0)].total)}`);
}
const m = summary['m32/4'];
if (m) {
  const gain = Math.max(m.v4.worst - m.s1.worst, m.v4.mean - m.s1.mean);
  const regress = Object.entries(summary).filter(([, v]) => v.s1.worst > v.v4.worst || v.s1.mean > v.v4.mean).map(([k]) => k);
  console.log(`\nCONTRACT (b): m32 at 4 px gains ${fmt(gain)} T (needs >= 5,000); lists with a higher worst or mean: ${regress.length ? regress.join(', ') : 'none'} -> ${gain >= 5000 && !regress.length ? 'GAIN' : 'NO GAIN'}`);
}
mkdirSync(BUILD, { recursive: true });
const tag = arg('--tag', vname + (posesFile.endsWith('e0/poses.json') ? '' : '-extra'));
writeFileSync(join(BUILD, `perf-${tag}.json`), JSON.stringify({ variant: vname, posesFile, summary, v4, s1 }) + '\n');
console.log(failed ? `\nFAIL: ${failed} checks failed` : `\nPASS: all ${2 * n} renders equal the reference (window, ray arrays, attributes) and the DDA steps match`);
process.exit(failed ? 1 : 0);
