#!/usr/bin/env node
"use strict";
// check.mjs -- L2's limits (CONTRACT section 2).  Needs arcade/build/v4.
//   node arcade/spike/ray-eval/l2/check.mjs     both variants and the faults (some minutes); writes build/check.json; exit 1 on a miss
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTree, romReport, productionImage } from '../l1/tree.mjs';
import { VARIANTS, l2Patches } from './patches.mjs';
import { castSeams, drawSeamWalls } from './ref.mjs';
import { loadWalk, stillPoses, geometry, viewAttrs, windowColours, mulberry32 } from '../look/lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const BUILD = join(HERE, 'build');
const E0 = JSON.parse(readFileSync(join(HERE, '../e0/poses.json'), 'utf8')).lists;
const fmt = (v) => Math.round(v).toLocaleString('en-US');
const signed = (v) => (v >= 0 ? '+' : '') + fmt(v);
let failed = 0;
const check = (ok, text) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); if (!ok) failed++; };
const tree = (name, patches) => makeTree(join(BUILD, 'trees', name), patches);
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Every E0 pose, cold, into alternating files, the window pre-filled with garbage; variant null = v4. */
async function poses(t, variant, { stopAtFirst = false } = {}) {
  const L = await t.load('arcade/spike/ray-eval/e0/lib.mjs'), R = L.R;
  const sets = {};
  let renders = 0, bad = 0, first = null;
  for (const name of Object.keys(E0)) for (const colw of [4, 2]) {
    const def = L.mapDef(name), M = L.machine(def, colw), m = M.m, S = M.S, r = L.rng(0xE200 + colw), rows = [];
    E0[name].poses.forEach((p, k) => {
      if (stopAtFirst && bad) return;
      const file = k & 1, base = file ? 0x6000 : 0x4000;
      for (let row = 0; row < 96; row++) for (let c = 0; c < 16; c++) m.ram[base + R.rowAddr(48 + row) + 8 + c] = r.int(0, 255);
      for (let i = 0; i < 64; i++) { m.ram[S.RAY_HHR + i] = r.int(0, 255); m.ram[S.RAY_PIR + i] = r.int(0, 255); m.ram[S.RAY_DISTL + i] = r.int(0, 255); m.ram[S.RAY_DISTH + i] = r.int(0, 255); }
      for (let i = 0xE1AE; i < 0xE1C0; i++) m.ram[i] = r.int(0, 255);                       // (L2's variables: garbage too)
      const before = R.dfileOf(m, file);
      M.cold(p);
      const x = M.measure(p, file);
      const after = R.dfileOf(m, file), exp = Uint8Array.from(before.bitmap), cast = R.castFrame(def.map, p, colw);
      if (variant) drawSeamWalls(exp, def.map, p, colw, variant); else R.drawWalls(exp, cast);
      let n = R.diffCount(exp, after.bitmap) + R.diffCount(before.attrs, after.attrs);
      const got = R.rayArrays(m, S, 128 / colw);
      for (const [key, want] of [['hh', cast.hh], ['pi', cast.pi], ['dist', cast.dist]]) n += got[key].filter((v, i) => v !== want[i]).length;
      renders++; rows.push(x);
      if (n) { bad++; first ??= `${name}/${colw} pose ${k} (${p.x}, ${p.y}, ${p.a}): ${n} differences`; }
    });
    sets[`${name}/${colw}`] = rows;
    if (stopAtFirst && bad) break;
  }
  return { renders, bad, first, sets };
}

/** Walk frames and stills (colw 4) on the compiled Vaults. */
async function walkFrames(t, variant) {
  const run = await t.load('arcade/spike/ray-eval/look/vaults-run.mjs');
  const R = await t.load('arcade/tests/m8-common.mjs');
  const { WIN_RUNS } = await t.load('tests/arcade-m8-vaults-script.mjs');
  const walk = loadWalk(), attrs = viewAttrs(walk.attrs);
  const { m, S } = run.record(WIN_RUNS, { stopAfter: 40 });
  for (let i = 0; i < 16; i++) m.ram[S.SPR_TAB + 8 * i] = 0;
  const rnd = mulberry32(1), cases = [...Object.values(walk.walks).flat(), ...stillPoses(walk)];
  let bad = 0, k = 0;
  for (const c of cases) {
    const file = k++ & 1, base = file ? 0x6000 : 0x4000;
    m.ram.set(c.map, S.MAP_RAM);
    for (let r = 0; r < 96; r++) for (let x = 0; x < 16; x++) m.ram[base + R.rowAddr(48 + r) + 8 + x] = (rnd() * 256) | 0;
    const got = R.renderAt(m, S, c, file), b = new Uint8Array(6144);
    drawSeamWalls(b, c.map, c, 4, variant);
    let n = 0;
    for (let r = 0; r < 96; r++) for (let x = 0; x < 16; x++) { const a = R.rowAddr(48 + r) + 8 + x; if (got.bitmap[a] !== b[a]) n++; }
    if (!eq(windowColours(got.bitmap, got.attrs), windowColours(b, attrs))) n++;
    if (n) bad++;
  }
  return { frames: cases.length, bad };
}

/** CONTRACT section 1: the integer half q against the float geometry, and section 3's pixel share.  Over the E0 poses (colw 4) and the walk. */
async function refStats(variant) {
  const L = await import('../e0/lib.mjs');
  const walk = loadWalk(), cases = [];
  for (const name of Object.keys(E0)) { const def = L.mapDef(name); for (const p of E0[name].poses) cases.push({ ...p, map: def.map, set: name }); }
  cases.push(...walk.walks.win.map((p) => ({ ...p, set: 'win walk' })));
  const out = {};
  for (const c of cases) {
    const o = (out[c.set] ??= { rays: 0, qDiffer: 0, pairs: 0, seams: 0, seamDiffer: 0, wallPx: 0, changed: 0 });
    const r = castSeams(c.map, c, 4, variant), g = geometry(c.map, c, 4);
    const qf = g.rays.map((x) => (x.uRaw < 0.5 ? 1 : 0));
    for (let j = 0; j < r.rays.length; j++) {
      o.rays++; if (r.rays[j].q !== qf[j]) o.qDiffer++;
      if (!j) continue;
      o.pairs++; if (r.seam[j]) o.seams++;
      const a = r.rays[j - 1], b = r.rays[j];
      const fl = a.cell !== b.cell || a.side !== b.side || (variant === 'B' && qf[j - 1] !== qf[j]);
      if (fl !== r.seam[j]) o.seamDiffer++;
    }
    const plain = new Uint8Array(6144), seamed = new Uint8Array(6144);
    const { drawWalls } = await import('../../../../src/tools/raycast-ref.js');
    drawWalls(plain, r.cast); drawSeamWalls(seamed, c.map, c, 4, variant);
    for (let i = 0; i < 6144; i++) { let d = plain[i] ^ seamed[i]; while (d) { o.changed += d & 1; d >>= 1; } }
    for (let j = 0; j < r.rays.length; j++) o.wallPx += 2 * r.cast.hh[j] * 4;
  }
  return out;
}

const result = { variants: {} };
const base = tree('base', []);
check(eq(base.image, productionImage()), 'limit 6: the unpatched tree\'s runtime is byte-identical to production v4');
const b = await poses(base, null);
check(b.bad === 0, `unpatched copy: ${b.renders} renders equal the reference`);
const baseRom = romReport(base.syms);
const worst = (rows, k) => rows.reduce((s, x) => Math.max(s, x[k]), 0), mean = (rows, k) => rows.reduce((s, x) => s + x[k], 0) / rows.length;
for (const variant of VARIANTS) {
  console.log(`\n== variant ${variant}`);
  const t = tree(`l2-${variant}`, l2Patches(variant));
  const p = await poses(t, variant);
  check(p.bad === 0, `limit 1, E0: ${p.renders} renders with a garbage window: ${p.bad} differ${p.first ? ' (' + p.first + ')' : ''}`);
  const w = await walkFrames(t, variant);
  check(w.bad === 0, `limit 1, walks and stills (compiled Vaults): ${w.frames} frames, ${w.bad} differ`);
  console.log('  ray_render, cold, T: v4 -> variant (rise)');
  console.log('  | list | colw | worst v4 | worst | rise | mean v4 | mean | rise | cast rise mean | draw rise mean / largest of any pose |');
  console.log('  |---|---|---|---|---|---|---|---|---|---|');
  const speed = {};
  let speedOk = true;
  for (const [key, rows] of Object.entries(p.sets)) {
    const [name, colw] = key.split('/'), br = b.sets[key], limit = colw === '4' ? 10000 : 20000;
    const s = { baseWorst: worst(br, 'total'), worst: worst(rows, 'total'), baseMean: mean(br, 'total'), mean: mean(rows, 'total'),
      castRise: mean(rows, 'cast') - mean(br, 'cast'), drawRise: mean(rows, 'draw') - mean(br, 'draw'), drawMaxAbs: rows.reduce((q, x, i) => Math.max(q, Math.abs(x.draw - br[i].draw)), 0) };
    speed[key] = s;
    if (s.worst - s.baseWorst > limit || s.mean - s.baseMean > limit) speedOk = false;
    console.log(`  | ${name} | ${colw} | ${fmt(s.baseWorst)} | ${fmt(s.worst)} | ${signed(s.worst - s.baseWorst)} | ${fmt(s.baseMean)} | ${fmt(s.mean)} | ${signed(s.mean - s.baseMean)} | ${signed(s.castRise)} | ${signed(s.drawRise)} / ${s.drawMaxAbs} |`);
  }
  check(speedOk, 'limit 3: every worst and mean rise is within 10,000 T (4 px) / 20,000 T (2 px)');
  const rom = romReport(t.syms), grow = rom.rtEnd - baseRom.rtEnd;
  const mods = Object.entries(rom.mods).filter(([k, s]) => s !== baseRom.mods[k]).map(([k, s]) => `${k} ${s - baseRom.mods[k] >= 0 ? '+' : ''}${s - baseRom.mods[k]}`);
  const ram = t.syms.R4_END - base.syms.R4_END;
  check(grow <= 200 && rom.rtEnd <= 0x4000, `limit 4, ROM: RT_END +${grow} B (${rom.free} B free after it); modules: ${mods.join(', ')}`);
  check(ram <= 8 && t.syms.R4_END <= 0xE1C0, `limit 4, RAM: ${ram} B, $${base.syms.R4_END.toString(16)}-$${(t.syms.R4_END - 1).toString(16)}`);
  const stats = await refStats(variant);
  console.log('  reference statistics, colw 4:');
  for (const [set, o] of Object.entries(stats)) console.log(`  ${set}: seams on ${(100 * o.seams / o.pairs).toFixed(1)} % of ray pairs; wall pixels changed ${(100 * o.changed / o.wallPx).toFixed(2)} %; integer q against float u: ${o.qDiffer} of ${o.rays} rays differ; seam decisions unlike float geometry: ${o.seamDiffer} of ${o.pairs}`);
  result.variants[variant] = { renders: p.renders, bad: p.bad, walk: w, speed, romGrow: grow, free: rom.free, mods, ram, stats };
}
console.log('\n== limit 2: seeded faults (the check must report differences)');
for (const [variant, fault, what] of [['B', 'noflip', 'variant B without the negO flip'], ['A', 'ray0', 'variant A, ray 0 allowed a seam'], ['B', 'ray0', 'variant B, ray 0 allowed a seam']]) {
  const t = tree(`fault-${variant}-${fault}`, l2Patches(variant, fault));
  const p = await poses(t, variant);
  check(p.bad > 0, `fault "${what}": ${p.bad ? `detected, ${p.bad} of ${p.renders} renders differ (first: ${p.first})` : 'NOT detected'}`);
}
mkdirSync(BUILD, { recursive: true });
writeFileSync(join(BUILD, 'check.json'), JSON.stringify(result, null, 1));
console.log(failed ? `\n${failed} checks FAILED` : '\nevery check passed');
process.exit(failed ? 1 : 0);
