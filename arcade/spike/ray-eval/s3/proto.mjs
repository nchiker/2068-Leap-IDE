"use strict";
// S3 sections 2 and 3: the prototype of option C (clamp the drawn size) in throwaway copies of runtime v4, checked bit for bit against the
// JS reference and measured on the recorded Vaults runs; plus the estimate for option G.  Exit 1 when a check fails.
//   node proto.mjs > proto-output.txt
import { join, relative } from 'node:path';
import * as P from '../../../tests/m8-common.mjs';
import { rng } from '../../../tests/m3-scenes.mjs';
import { makeTree, romReport, productionImage } from '../l1/tree.mjs';
import { HERE, ROOT, NOCAP, fmt, maxOf, avg, drawCap, projectCap, machineAssets, instsOf, renderCheck, capture, replayMachine, rd16 } from './lib.mjs';
const { compile } = await import(join(ROOT, 'src/lang/arcade/arcade-compile.js'));
const { VAULTS_SRC, VAULTS_ASSETS } = await import(join(ROOT, 'tests/arcade-m8-vaults-harness.mjs'));
const { loadRuntime, runsToStick, BUDGET } = await import(join(ROOT, 'tests/arcade-m8-vaults-perf.mjs'));
const { WIN_RUNS, LOSE_RUNS } = await import(join(ROOT, 'tests/arcade-m8-vaults-script.mjs'));

let failed = 0;
const check = (ok, text) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); if (!ok) failed++; };
const CAPS = [32, 24];
const patchOf = (cap) => ['raybb.asm', '    ld a,(hl)\n    ld (iy+BR_HGT),a\n',
  `    ld a,(hl)\n    cp ${cap + 1}                       ; S3: the drawn size stops growing at hgt = ${cap}\n    jr c,.s3cap\n    ld a,${cap}\n.s3cap:\n    ld (iy+BR_HGT),a\n`];

console.log('S3 prototype: option C, the drawn size clamped (hgt <= cap).  TSRun, no contention.\n');
const prodR = P, prodS = P.runtime().syms;
const base = makeTree(join(HERE, 'build/base'), []);
check(Buffer.compare(base.image, productionImage()) === 0, 'the unpatched copy\'s runtime.bin is byte-identical to production v4');
const variants = [];
for (const cap of CAPS) {
  const t = makeTree(join(HERE, `build/cap${cap}`), [patchOf(cap)]);
  const R = await t.load('arcade/tests/m8-common.mjs');
  const added = romReport(t.syms).rtEnd - romReport(base.syms).rtEnd;
  variants.push({ cap, t, R, S: R.runtime().syms, dir: relative(ROOT, join(t.out, 'arcade/build/v4')), added });
  check(added <= 32 && added > 0, `cap ${cap}: ROM +${added} B (RT_END ${romReport(base.syms).rtEnd} -> ${romReport(t.syms).rtEnd}, free ${romReport(t.syms).free} B); RAM 0 B`);
}

// ---- the recorded runs ------------------------------------------------------------------------------------------------------------
const NAMES_N = 6;
const compileOn = (dir) => { const rt = loadRuntime(dir); const res = compile(VAULTS_SRC, { runtime: rt.rt, image: rt.img, assets: VAULTS_ASSETS }); if (res.errors.length) throw new Error('compile'); return { res, S: { ...rt.rt.symbols, ...rt.rt.constants } }; };
const RUNS = [['win', WIN_RUNS], ['lose', LOSE_RUNS]].map(([name, rr]) => ({ name, n: rr.reduce((s, [, k]) => s + k, 0), stick: runsToStick(rr) }));
const GAME_ARRAYS = ['EX', 'EY', 'EH', 'EA', 'EF', 'EV', 'GA', 'OA', 'GV', 'PV'];
const stateProbe = (res, S) => (m) => {
  const vars = Object.entries(res.map.vars).map(([k, a]) => [k, rd16(m, a)]);
  const arrays = GAME_ARRAYS.map((k) => [k, Array.from({ length: res.map.arrays[k].n + 1 }, (_, i) => rd16(m, res.map.arrays[k].addr + 2 * i))]);
  const sceneAt = res.gen.symbols.scene.cur;
  return { scene: rd16(m, sceneAt) & 255, key: JSON.stringify([vars, arrays]), st: rd16(m, res.map.vars.ST) };
};
const prod = compileOn('arcade/build/v4');
const r = rng(0x53C0);
for (const run of RUNS) {
  const c = await capture(prodR, prod.S, prod.res, { ticks: run.n, stick: run.stick, probe: stateProbe(prod.res, prod.S) });
  run.prod = c;
  const m = await replayMachine(prodR, prod.S, prod.res, run.stick), assets = machineAssets(prod.S, m, NAMES_N);
  run.prodReplay = c.calls.map((x, k) => renderCheck(prodR, prod.S, m, x, { assets, r, file: k & 1 }));
  check(run.prodReplay.every((o) => !o.bad.length), `${run.name}: production equals the unchanged reference on all ${c.calls.length} frames`);
}

for (const v of variants) {
  console.log(`\n==== cap ${v.cap} ====`);
  const mine = compileOn(v.dir);
  let notCapRef = 0, prodVsCapRef = 0;
  for (const run of RUNS) {
    // 1. the same captured states on the copy, against the capped reference
    const m = await replayMachine(v.R, mine.S, mine.res, run.stick), assets = machineAssets(mine.S, m, NAMES_N);
    const rows = run.prod.calls.map((x, k) => {
      const o = renderCheck(v.R, mine.S, m, x, { assets, r, file: k & 1, cap: v.cap });
      // the check can fail: the copy against the unchanged reference, and production's picture against the capped reference
      const insts = instsOf(x.tab), cast = o.cast;
      const exp = new Uint8Array(6144); v.R.drawWalls(exp, cast);
      const a = Uint8Array.from(exp), b = Uint8Array.from(exp);
      drawCap(v.R, a, cast, insts, assets, x.pose, NOCAP); drawCap(v.R, b, cast, insts, assets, x.pose, v.cap);
      const refDiff = v.R.diffCount(a, b);
      const p = run.prodReplay[k];
      const picDiff = prodR.diffCount(p.bitmap, o.bitmap);
      if (refDiff) { notCapRef++; }
      if (picDiff) prodVsCapRef++;
      const reached = insts.some((s) => { if (!s.visible) return false; const q = projectCap(v.R, s, assets[s.asset], x.pose, 32, 32, NOCAP); return q && q.hgt > v.cap; });
      return { x, o, p, refDiff, picDiff, reached };
    });
    run.rows = rows;
    check(rows.every((q) => !q.o.bad.length), `${run.name}: the copy equals the capped reference on all ${rows.length} frames (window bytes, attributes, BB_TAB)${rows.find((q) => q.o.bad.length) ? ': ' + rows.find((q) => q.o.bad.length).o.bad.join() : ''}`);
    check(rows.every((q) => (q.picDiff === 0) === (q.refDiff === 0)), `${run.name}: the copy's picture differs from production's exactly on the frames where the capped reference differs from the unchanged one`);
    const sav = rows.map((q) => q.p.total - q.o.total), nreach = rows.filter((q) => !q.reached);
    console.log(`  ${run.name}, replay of the same states: frames whose picture changes ${rows.filter((q) => q.picDiff).length} of ${rows.length}; frames saving >= 5,000 T: ${sav.filter((s) => s >= 5000).length}; largest saving ${fmt(maxOf(sav))}; mean saving ${fmt(avg(sav))}`);
    console.log(`    ray_render worst ${fmt(maxOf(rows.map((q) => q.p.total)))} -> ${fmt(maxOf(rows.map((q) => q.o.total)))}; mean ${fmt(avg(rows.map((q) => q.p.total)))} -> ${fmt(avg(rows.map((q) => q.o.total)))}; ray_bb worst ${fmt(maxOf(rows.map((q) => q.p.bbT)))} -> ${fmt(maxOf(rows.map((q) => q.o.bbT)))}`);
    console.log(`    frames with no billboard past the cap: ${nreach.length}, added T on them ${fmt(-maxOf(nreach.map((q) => q.p.total - q.o.total)))} .. ${fmt(-Math.min(...nreach.map((q) => q.p.total - q.o.total)))}`);
    const bbd = rows.filter((q) => q.p.bb.some((e, i) => e.depth !== q.o.bb[i].depth || e.col !== q.o.bb[i].col));
    console.log(`    BB_TAB differs from production (same state) on ${bbd.length} frames${bbd.length ? ': ' + bbd.slice(0, 8).map((q) => `tick ${q.x.tick} ` + q.p.bb.map((e, i) => (e.depth !== q.o.bb[i].depth || e.col !== q.o.bb[i].col ? `inst ${i} ${e.depth}/${e.col} -> ${q.o.bb[i].depth}/${q.o.bb[i].col}` : '')).filter(Boolean).join(', ')).join('; ') : ''}`);

    // 2. the whole game on the copy runtime
    const g = await capture(v.R, mine.S, mine.res, { ticks: run.n, stick: run.stick, probe: stateProbe(mine.res, mine.S) });
    const stats = (ticks) => {
      const all = ticks.slice(3), t = all.map((q) => q.t).sort((a, b) => a - b);
      const play = ticks.filter((q, k) => k >= 3 && [q, ticks[k - 1], ticks[k - 2]].every((u) => u.probe.scene === 2));   // (not the first two ticks of a scene: the runtime paints it into both files)
      return { p95: t[Math.floor(t.length * 0.95)], median: t[t.length >> 1], worst: t[t.length - 1], worstPlay: maxOf(play.map((q) => q.t)), nplay: play.length, over: all.filter((q) => q.t > BUDGET).length, overPlay: play.filter((q) => q.t > BUDGET).length,
        render: maxOf(g.calls.map(() => 0)) };
    };
    const a = stats(run.prod.ticks), b = stats(g.ticks);
    const first = run.prod.ticks.findIndex((q, k) => g.ticks[k]?.probe.key !== q.probe.key);
    console.log(`  ${run.name}, the whole game: whole tick 95th ${fmt(a.p95)} -> ${fmt(b.p95)}; worst ${fmt(a.worst)} -> ${fmt(b.worst)}; worst play tick (play scene, without its first two ticks: ${a.nplay} / ${b.nplay} ticks) ${fmt(a.worstPlay)} -> ${fmt(b.worstPlay)}; over ${fmt(BUDGET)}: ${a.over} -> ${b.over} (of them play ticks ${a.overPlay} -> ${b.overPlay})`);
    console.log(`    in-game ray_render worst ${fmt(maxOf(run.prod.calls.map((q) => q.t)))} -> ${fmt(maxOf(g.calls.map((q) => q.t)))}`);
    console.log(`    game state (all variables and the game arrays at each tick's end): ${first < 0 ? 'identical to production on every tick' : `first differs at tick ${first + 1}`}; ticks run ${run.prod.ticks.length} / ${g.ticks.length}`);
  }
  check(notCapRef > 0 && prodVsCapRef > 0, `the check can fail: on the runs the capped reference differs from the unchanged one on ${notCapRef} frames, production's picture from the copy's on ${prodVsCapRef}`);

  // 3. M1 cases (wraith 16 x 16 and 2 x) and random scenes
  const dbl = (bytes) => { const bits = bytes.flatMap((x) => Array.from({ length: 8 }, (_, k) => (x >> (7 - k)) & 1)).flatMap((x) => [x, x]); return Array.from({ length: bits.length / 8 }, (_, n) => bits.slice(8 * n, 8 * n + 8).reduce((s, x) => (s << 1) | x, 0)); };
  const wm = await replayMachine(v.R, mine.S, mine.res, RUNS[0].stick), wr = machineAssets(mine.S, wm, NAMES_N)[1];
  const two = [{ w: 16, h: 16, phases: 1, nframes: 1, frames: [wr.frames[0]] }, { w: 32, h: 32, phases: 1, nframes: 1, frames: [wr.frames[0].flatMap((row) => { const d = { m: dbl(row.m), i: dbl(row.i) }; return [d, d]; })] }];
  const open = new Uint8Array(1024);
  for (let i = 0; i < 32; i++) for (const q of [i, 992 + i, i * 32, i * 32 + 31]) open[q] = 1;
  let m1n = 0, m1bad = 0, m1caught = 0;
  for (const colw of [4, 2]) {
    const game = v.R.rayGame({ view: { colw, mw: 32, mh: 32, cells: open }, assets: two, insts: [0] });
    const m = v.R.bootIdle(game, 3), assets = two.map((x) => v.R.normAsset(x));
    for (let ai = 0; ai < 2; ai++) for (const depth of [64, 96, 128, 192, 256, 264, 320, 384, 448, 512]) for (const a of [0, 13, 32, 77, 128, 201]) for (const off of [0, 16, -16, 32, -32, 48, -48, 64, -64, 80, -80, 96, -96]) {
      const cs = v.R.cosa8(a), sn = v.R.sina8(a), pose = { x: 16 * 256 + 37, y: 16 * 256 + 91, a }, d = depth + 2, ty = off * v.R.mulP(d) / 64;
      const x = pose.x + Math.round((d * cs - ty * sn) / 256), y = pose.y + Math.round((d * sn + ty * cs) / 256);
      const tab = new Uint8Array(128);
      tab.set([1, ai, x & 255, x >> 8, y & 255, y >> 8, 0, 0]);
      const o = renderCheck(v.R, game.syms, m, { pose, tab }, { assets, r, cap: v.cap, file: m1n & 1 });
      m1n++; if (o.bad.length) m1bad++;
    }
  }
  check(m1bad === 0, `M1 cases: ${m1n} renders (wraith 16 x 16 and 32 x 32, both column widths) equal the capped reference, ${m1bad} mismatches`);
  for (const colw of [4, 2]) {
    let n = 0, bad = 0, reached = 0, refDiffers = 0, m1fail = null;
    const rs = rng(0x5C00 + colw);
    for (let batch = 0; batch < 20; batch++) {
      const raw = Array.from({ length: 6 }, () => v.R.randomAsset(rs, rs.pick([8, 16, 24, 32]), rs.pick([1, 2, 5, 8, 12, 16, 20, 24, 32, 40, 48]), 1, rs.int(1, 3)));
      const mw = rs.pick([16, 32]), cells = v.R.randomCells(rs, mw, mw, rs.pick([0.04, 0.12, 0.25]));
      const game = v.R.rayGame({ view: { colw, mw, mh: mw, cells }, assets: raw, insts: Array.from({ length: 16 }, (_, i) => i % 6) });
      const m = v.R.bootIdle(game, 3), assets = raw.map((x) => v.R.normAsset(x));
      const map = v.R.loadMap(v.R.rleEncode(cells), mw, mw);
      for (let k = 0; k < 105; k++) {
        const pose = v.R.randomPose(rs, map, mw, mw), cs = v.R.cosa8(pose.a), sn = v.R.sina8(pose.a);
        const tab = new Uint8Array(128), ni = rs.pick([1, 1, 2, 3, 6, 16]);
        for (let i = 0; i < ni; i++) {
          const d = rs.chance(0.7) ? rs.int(40, 700) : rs.int(-200, 3000), l = rs.int(-d >> 0, Math.abs(d));
          const x = (pose.x + ((d * cs - l * sn) >> 8)) & 0xFFFF, y = (pose.y + ((d * sn + l * cs) >> 8)) & 0xFFFF;
          tab.set([1, rs.int(0, 5), x & 255, x >> 8, y & 255, y >> 8, rs.int(0, 3), 0], 8 * i);
        }
        const o = renderCheck(v.R, game.syms, m, { pose, tab, map }, { assets, r: rs, cap: v.cap, file: k & 1 });
        n++;
        if (o.bad.length) { bad++; m1fail ??= o.bad.join(); }
        const exp = new Uint8Array(6144), exp2 = new Uint8Array(6144);
        drawCap(v.R, exp, o.cast, instsOf(tab), assets, pose, NOCAP); drawCap(v.R, exp2, o.cast, instsOf(tab), assets, pose, v.cap);
        if (v.R.diffCount(exp, exp2)) refDiffers++;
      }
    }
    check(bad === 0 && n >= 2000 && refDiffers > 100, `colw ${colw}: ${n} random scenes equal the capped reference, ${bad} mismatches${m1fail ? ' (' + m1fail + ')' : ''}; on ${refDiffers} of them the unchanged reference draws another picture (so the check can tell them apart)`);
  }
}

// ---- option G: an estimate -------------------------------------------------------------------------------------------------------------
console.log('\n==== option G (8 px grid for near billboards), ESTIMATE ONLY, not built ====');
console.log('Per drawn row the generated code spends about 64-68 T per ray column (two BIT (IX+d), two JR, AND / OR: instruction timings), plus 18 T per byte.');
console.log('An 8 px grid keeps one such test per byte, so about 66 T x (ray columns - bytes) x rows is saved in the rows. Code generation and a');
console.log('possible extra per-pair depth test are not counted.  colw 4, billboards with tx < threshold, on the production frames:');
for (const th of [320, 384, 512]) for (const run of RUNS) {
  const est = run.prodReplay.map((o) => o.shape.filter((s) => s.tx < th).reduce((a, s) => a + 66 * (s.rays - s.bytes) * s.rows, 0));
  console.log(`  threshold ${th}, ${run.name}: frames with an estimated saving >= 5,000 T: ${est.filter((e) => e >= 5000).length}; largest ${fmt(maxOf(est))}; on the costliest ray_render frame ${fmt(est[run.prodReplay.reduce((b, o, i) => (o.total > run.prodReplay[b].total ? i : b), 0)])}`);
}

console.log(`\n${failed ? `FAIL: ${failed} checks` : 'PASS: every check'}`);
process.exit(failed ? 1 : 0);
