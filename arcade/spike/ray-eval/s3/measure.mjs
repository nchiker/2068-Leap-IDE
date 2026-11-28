"use strict";
// S3 section 1: the cost of near billboards on the production runtime v4 (M1 one billboard, M2 the recorded Vaults runs, M3 forced Vaults
// pictures).  Every counted render is compared with the JS reference.  Exit 1 on a mismatch.      node measure.mjs > measure-output.txt
import { join } from 'node:path';
import * as R from '../../../tests/m8-common.mjs';
import { rng } from '../../../tests/m3-scenes.mjs';
import { ROOT, fmt, maxOf, avg, projectCap, drawCap, machineAssets, instsOf, renderCheck, capture, replayMachine, readAsset, setState, cold, stepRender } from './lib.mjs';
const { compile } = await import(join(ROOT, 'src/lang/arcade/arcade-compile.js'));
const { VAULTS_SRC, VAULTS_ASSETS } = await import(join(ROOT, 'tests/arcade-m8-vaults-harness.mjs'));
const { loadRuntime, runsToStick, BUDGET } = await import(join(ROOT, 'tests/arcade-m8-vaults-perf.mjs'));
const { WIN_RUNS, LOSE_RUNS } = await import(join(ROOT, 'tests/arcade-m8-vaults-script.mjs'));

const S = R.runtime().syms;
const r = rng(0x5300);
let failed = 0, renders = 0;
const checked = (name, o) => { renders++; if (o.bad.length) { failed++; if (failed < 10) console.log(`FAIL ${name}: ${o.bad.join(' | ')}`); } return o; };

// the compiled Vaults and its assets as the runtime holds them
const RT = loadRuntime();
const res = compile(VAULTS_SRC, { runtime: RT.rt, image: RT.img, assets: VAULTS_ASSETS });
if (res.errors.length) throw new Error('compile');
const VS = { ...S, ...RT.rt.constants };
const stickWin = runsToStick(WIN_RUNS), stickLose = runsToStick(LOSE_RUNS);
const vm0 = await replayMachine(R, VS, res, stickWin);
const vassets = machineAssets(VS, vm0, 6);
const names = ['vl_marker', 'vl_wraith', 'vl_gem', 'vl_potion', 'vl_key', 'vl_treasure'];      // the order of the SPRITE declarations
if (vassets.some((a, i) => a.h !== VAULTS_ASSETS.sprites[names[i]].h)) throw new Error('asset order differs');
const wraith = vassets[names.indexOf('vl_wraith')];

// ---- M1 --------------------------------------------------------------------------------------------------------------------------
const toRaw = (a) => ({ w: a.wb * 8, h: a.h, phases: 1, nframes: 1, frames: [a.frames[0]] });
function double(a) {
  const dbl = (bytes) => { const bits = bytes.flatMap((b) => Array.from({ length: 8 }, (_, k) => (b >> (7 - k)) & 1)).flatMap((v) => [v, v]); return Array.from({ length: bits.length / 8 }, (_, n) => bits.slice(8 * n, 8 * n + 8).reduce((s, v) => (s << 1) | v, 0)); };
  return { w: a.wb * 16, h: a.h * 2, phases: 1, nframes: 1, frames: [a.frames[0].flatMap((row) => { const d = { m: dbl(row.m), i: dbl(row.i) }; return [d, d]; })] };
}
const M1A = [['wraith 16x16', toRaw(wraith)], ['wraith 2x 32x32', double(wraith)], ['random 16x16', R.randomAsset(rng(1), 16, 16, 1, 1)], ['random 32x32', R.randomAsset(rng(2), 32, 32, 1, 1)], ['random 32x48', R.randomAsset(rng(3), 32, 48, 1, 1)]];
const TX = [64, 96, 128, 192, 256, 264, 320, 384, 448, 512];
const OFFS = [0, 16, -16, 32, -32, 48, -48, 64, -64, 80, -80, 96, -96];
const ANGLES = [0, 13, 32, 77, 128, 201];
const open = new Uint8Array(1024);
for (let i = 0; i < 32; i++) for (const p of [i, 992 + i, i * 32, i * 32 + 31]) open[p] = 1;
const PX = 16 * 256 + 37, PY = 16 * 256 + 91;
/** the world position nearest to (depth, screen offset) with tx >= depth: the smallest tx, then the nearest centre column. */
function place(asset, depth, off, a) {
  const pose = { x: PX, y: PY, a }, cs = R.cosa8(a), sn = R.sina8(a);
  const d = depth + 1, ty = off * R.mulP(d) / 64;
  const cx = PX + Math.round((d * cs - ty * sn) / 256), cy = PY + Math.round((d * sn + ty * cs) / 256);
  let best = null;
  for (let dx = -6; dx <= 6; dx++) for (let dy = -6; dy <= 6; dy++) {
    const inst = { x: cx + dx, y: cy + dy };
    const p = projectCap(R, inst, asset, pose, 32, 32, 48);
    if (!p || p.tx < depth) continue;
    const score = (p.tx - depth) * 100 + Math.abs(p.sxc - 64 - off);
    if (!best || score < best.score) best = { score, inst, p, pose };
  }
  return best;      // null: not drawable there (off >= 192 or no tx)
}
console.log('S3 measurement on the production runtime v4 (TSRun T-states, interrupts off, no contention).\n');
console.log('M1. One billboard, no wall occlusion: T added to ray_render, cold caches. "centre" = centre on the middle column, viewer angle 0.');
console.log('    "worst" = over 13 screen offsets x 6 viewer angles. hpx / wpx = drawn rows / pixel width before clipping; rows / cols = visible at the centre.');
const m1 = {};
for (const colw of [4, 2]) {
  const g = R.rayGame({ view: { colw, mw: 32, mh: 32, cells: open }, assets: M1A.map((x) => x[1]), insts: [0] });
  const m = R.bootIdle(g, 3);
  const assets = M1A.map((x) => R.normAsset(x[1]));
  const baseT = new Map();
  const base = (pose) => {
    if (!baseT.has(pose.a)) { const tab = new Uint8Array(128); baseT.set(pose.a, checked('M1 base', renderCheck(R, g.syms, m, { pose, tab }, { assets, r, isCold: true }))); }
    return baseT.get(pose.a);
  };
  console.log(`\ncolw ${colw}`);
  console.log('| asset | depth asked / tx | hpx x wpx | centre: rows x ray columns | centre: added T (of it ray_bb) | worst added T (offset, angle) | worst whole ray_render |');
  console.log('|---|---|---|---|---|---|---|');
  M1A.forEach(([name], ai) => {
    for (const depth of TX) {
      let centre = null, worst = null, worstTotal = 0;
      for (const a of ANGLES) for (const off of OFFS) {
        const pl = place(assets[ai], depth, off, a);
        if (!pl) continue;
        const tab = new Uint8Array(128);
        tab.set([1, ai, pl.inst.x & 255, pl.inst.x >> 8, pl.inst.y & 255, pl.inst.y >> 8, 0, 0]);
        const o = checked(`M1 ${colw} ${name} ${depth} ${off} ${a}`, renderCheck(R, g.syms, m, { pose: pl.pose, tab }, { assets, r, isCold: true, file: renders & 1 }));
        const b = base(pl.pose), added = o.total - b.total;
        const row = { added, bb: o.bbT - b.bbT, p: pl.p, off, a, shape: o.shape[0] };
        if (a === 0 && off === 0) centre = row;
        if (!worst || added > worst.added) worst = row;
        worstTotal = Math.max(worstTotal, o.total);
      }
      m1[`${colw}/${name}/${depth}`] = { centre, worst };
      const c = centre;
      console.log(`| ${name} | ${depth} / ${c.p.tx} | ${c.p.hpx} x ${c.p.wpx} | ${c.shape ? `${c.shape.rows} x ${c.shape.rays}` : 'none'} | ${fmt(c.added)} (${fmt(c.bb)}) | ${fmt(worst.added)} (${worst.off}, ${worst.a}) | ${fmt(worstTotal)} |`);
    }
  });
}

// ---- M2 --------------------------------------------------------------------------------------------------------------------------
console.log('\nM2. Every ray_render of the recorded Vaults runs, captured in the running game and replayed in order on one machine (warm caches, as in the game).');
const runs = {};
for (const [name, rr, stick] of [['win', WIN_RUNS, stickWin], ['lose', LOSE_RUNS, stickLose]]) {
  const n = rr.reduce((s, [, k]) => s + k, 0);
  const cap = await capture(R, VS, res, { ticks: n, stick });
  const m = await replayMachine(R, VS, res, stick);
  const rows = cap.calls.map((c, k) => {
    const o = checked(`M2 ${name} call ${k}`, renderCheck(R, VS, m, c, { assets: vassets, r, file: k & 1 }));
    return { ...c, replay: o.total, replayBB: o.bbT, shape: o.shape };
  });
  runs[name] = { rows, ticks: cap.ticks };
  const diff = rows.map((x) => x.replay - x.t);
  console.log(`${name}: ${n} ticks, ${rows.length} renders. ray_render in game: worst ${fmt(maxOf(rows.map((x) => x.t)))}, mean ${fmt(avg(rows.map((x) => x.t)))}; replayed: worst ${fmt(maxOf(rows.map((x) => x.replay)))}, mean ${fmt(avg(rows.map((x) => x.replay)))}; replay - game: min ${fmt(-maxOf(diff.map((v) => -v)))}, max ${fmt(maxOf(diff))}, ${diff.filter((v) => v !== 0).length} renders differ`);
  console.log(`  ray_bb per render: worst ${fmt(maxOf(rows.map((x) => x.replayBB)))}, mean ${fmt(avg(rows.map((x) => x.replayBB)))}; billboards drawn per render: mean ${avg(rows.map((x) => x.shape.length)).toFixed(2)}, most ${maxOf(rows.map((x) => x.shape.length))}`);
  const near = (lim) => rows.filter((x) => x.shape.some((s) => s.tx < lim)).length;
  console.log(`  renders with a drawn billboard nearer than 256 / 384 / 512: ${near(256)} / ${near(384)} / ${near(512)}; nearest drawn tx ${Math.min(...rows.flatMap((x) => x.shape.map((s) => s.tx)))}`);
}
console.log('\n  The five costliest ray_bb frames of each run, split by billboard (cold caches, so that the parts compare; "alone" and the cumulative columns are T of ray_bb)');
const bbOf = (m, st, tab) => { setState(VS, m, { ...st, tab }, 0); cold(R, VS, m, st.pose); return stepRender(R, VS, m).bb; };
for (const [name, { rows }] of Object.entries(runs)) {
  const m = await replayMachine(R, VS, res, name === 'win' ? stickWin : stickLose);
  for (const x of [...rows].sort((a, b) => b.replayBB - a.replayBB).slice(0, 5)) {
    const none = Uint8Array.from(x.tab);
    for (let i = 0; i < 16; i++) none[8 * i] = 0;
    const only = (ids) => { const t = Uint8Array.from(none); for (const i of ids) t[8 * i] = x.tab[8 * i]; return t; };
    const b0 = bbOf(m, x, none), all = bbOf(m, x, x.tab), shown = Array.from({ length: 16 }, (_, i) => i).filter((i) => x.tab[8 * i]);
    const drawn = [...x.shape].sort((a, b) => b.tx - a.tx);
    const parts = drawn.map((s) => ({ s, alone: bbOf(m, x, only([s.i])) - b0 }));
    const rest = bbOf(m, x, only(shown.filter((i) => !drawn.some((s) => s.i === i)))) - b0;
    const cum = drawn.map((_, k) => bbOf(m, x, only(drawn.slice(0, k + 1).map((s) => s.i))));
    const sum = b0 + rest + parts.reduce((s, p) => s + p.alone, 0);
    console.log(`  ${name} tick ${x.tick}: ray_render ${fmt(x.replay)} (game ${fmt(x.t)}), ray_bb all ${fmt(all)}; with none shown ${fmt(b0)}; ${shown.length} shown, ${drawn.length} drawn, the ${shown.length - drawn.length} undrawn cost ${fmt(rest)}; sum of the parts ${fmt(sum)} (all - sum = ${fmt(all - sum)})`);
    parts.forEach((p, k) => console.log(`      ${names[x.tab[8 * p.s.i + 1]]} tx ${p.s.tx}, ${p.s.rows} rows x ${p.s.rays} ray columns (${p.s.bytes} bytes): alone ${fmt(p.alone)}, cumulative far to near ${fmt(cum[k])}`));
  }
}

// ---- M3 --------------------------------------------------------------------------------------------------------------------------
console.log('\nM3. Forced pictures in Vaults\' maze (colw 4): k wraiths in front of the viewer in the long corridor, pose (2944, 7040, angle 0). Cold caches. A tick is 234,752 T.');
{
  const m = await replayMachine(R, VS, res, stickWin);
  const map = runs.win.rows[0].map, pose = { x: 2944, y: 7040, a: 0 };
  const empty = new Uint8Array(128);
  const walls = checked('M3 walls', renderCheck(R, VS, m, { pose, map, tab: empty }, { assets: vassets, r, isCold: true }));
  console.log(`  walls only: ray_render ${fmt(walls.total)}`);
  const wi = names.indexOf('vl_wraith');
  console.log('| depth | screen offsets of the k wraiths | k = 1 | k = 2 | k = 3 | k = 4 | k = 5 |');
  console.log('|---|---|---|---|---|---|---|');
  for (const [label, offs] of [['spread', [0, -48, 48, -24, 24]], ['stacked', [0, 2, -2, 4, -4]]]) for (const depth of [64, 128, 256, 384, 512]) {
    const cells = [1, 2, 3, 4, 5].map((k) => {
      const tab = new Uint8Array(128);
      for (let i = 0; i < k; i++) {
        const q = R.mulP(depth + i + 1), inst = { x: pose.x + depth + i, y: pose.y + Math.ceil(Math.abs(offs[i]) * q / 64) * Math.sign(offs[i]) };
        tab.set([1, wi, inst.x & 255, inst.x >> 8, inst.y & 255, inst.y >> 8, 0, 0], 8 * i);
      }
      const o = checked(`M3 ${label} ${depth} ${k}`, renderCheck(R, VS, m, { pose, map, tab }, { assets: vassets, r, isCold: true }));
      return `${fmt(o.total)} (${o.shape.length} drawn)`;
    });
    console.log(`| ${depth} | ${label} ${offs.join(' ')} | ${cells.join(' | ')} |`);
  }
}

console.log(`\n${failed ? 'FAIL' : 'PASS'}: ${renders} renders compared with the JS reference (window bytes and BB_TAB), ${failed} mismatches`);
process.exit(failed ? 1 : 0);
