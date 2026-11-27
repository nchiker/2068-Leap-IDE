#!/usr/bin/env node
"use strict";
// check.mjs -- L1's limits (CONTRACT section 3).  Needs arcade/build/v4 (node arcade/tools/build-runtime-v4.mjs).
//   node arcade/spike/ray-eval/l1/check.mjs            all candidates (some minutes); writes build/check.json; exit 1 on a miss
//   node arcade/spike/ray-eval/l1/check.mjs --faults   limit 2 only
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTree, romReport, productionImage } from './tree.mjs';
import { CANDS, NEW, l1Patches, bandAttrs } from './bands.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const BUILD = join(HERE, 'build');
const E0 = JSON.parse(readFileSync(join(HERE, '../e0/poses.json'), 'utf8')).lists;
const fmt = (v) => Math.round(v).toLocaleString('en-US');
let failed = 0;
const check = (ok, text) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); if (!ok) failed++; };
const tree = (name, patches) => makeTree(join(BUILD, 'trees', name), patches);
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Limit 1 on the E0 poses: -> { renders, bad, first, times: Map(key -> T), writerT: [per file] }; bands null = the unpatched copy (v4's own writer). */
async function poses(t, bands, { lists = Object.keys(E0), colws = [4, 2], stopAtFirst = false } = {}) {
  const L = await t.load('arcade/spike/ray-eval/e0/lib.mjs'), R = L.R;
  const times = new Map(), writerT = new Set();
  let renders = 0, bad = 0, first = null, bootBad = 0;
  for (const name of lists) for (const colw of colws) {
    const def = L.mapDef(name), M = L.machine(def, colw), m = M.m, S = M.S, r = L.rng(0x1100 + colw);
    const want = bandAttrs(bands ?? CANDS.v4), poses = E0[name].poses;
    if (!bands) for (let cy = 0; cy < 12; cy++) want.fill(cy < 6 ? 0x47 : 0x4F, (6 + cy) * 32 + 8, (6 + cy) * 32 + 24);   // the script game's own two attributes
    const inWin = (i) => { const cy = (i >> 5) - 6, cx = (i & 31) - 8; return cy >= 0 && cy < 12 && cx >= 0 && cx < 16; };
    for (const file of [0, 1]) for (let i = 0; i < 768; i++) if (inWin(i) && m.ram[(file ? 0x7800 : 0x5800) + i] !== want[i]) { bootBad++; first ??= `${name}/${colw}: after boot, file ${file} attribute ${i}`; break; }
    for (let k = 0; k < poses.length; k++) {
      const p = poses[k], file = k & 1, base = file ? 0x6000 : 0x4000;
      for (let row = 0; row < 96; row++) for (let c = 0; c < 16; c++) m.ram[base + R.rowAddr(48 + row) + 8 + c] = r.int(0, 255);
      for (let i = 0; i < 768; i++) if (inWin(i)) m.ram[base + 0x1800 + i] = r.int(0, 255);
      const before = R.dfileOf(m, file);
      if (bands) { const w = R.callRoutine(m, S.vm_attr_view, { a: file }); if (!w.spOk || !w.preserved) throw new Error('the writer broke SP or a preserved register'); writerT.add(w.t); }
      else { const w = R.callRoutine(m, S.vm_attr_view, { a: file }); writerT.add(w.t); }
      const written = R.dfileOf(m, file);
      M.cold(p);
      const x = M.measure(p, file);
      const after = R.dfileOf(m, file), exp = Uint8Array.from(before.bitmap);
      R.drawWalls(exp, R.castFrame(def.map, p, colw));
      let n = R.diffCount(exp, after.bitmap) + R.diffCount(written.attrs, after.attrs);            // (the render writes no attribute)
      for (let i = 0; i < 768; i++) n += (inWin(i) ? after.attrs[i] !== want[i] : after.attrs[i] !== before.attrs[i]) ? 1 : 0;
      renders++; times.set(`${name}/${colw}/${k}`, x.total);
      if (n) { bad++; first ??= `${name}/${colw} pose ${k}: ${n} bytes`; if (stopAtFirst) return { renders, bad, poseBad: bad, bootBad, first, times, writerT: [...writerT] }; }
    }
  }
  return { renders, bad: bad + bootBad, poseBad: bad, bootBad, first, times, writerT: [...writerT] };
}

/** Limit 1 on the walk frames and stills, with the compiled Vaults. */
async function walkFrames(t, bands) {
  const look = await t.load('arcade/spike/ray-eval/look/lib.mjs');
  const run = await t.load('arcade/spike/ray-eval/look/vaults-run.mjs');
  const { renderAt } = await t.load('arcade/tests/m8-common.mjs');
  const ref = await t.load('src/tools/raycast-ref.js');
  const { WIN_RUNS } = await t.load('tests/arcade-m8-vaults-script.mjs');
  const walk = look.loadWalk(join(HERE, '../look/walk.json')), attrs = bandAttrs(bands);
  const { m, S } = run.record(WIN_RUNS, { stopAfter: 39 });          // (below 40: record() asserts v4's two attribute bands at frame 40)
  for (let i = 0; i < 16; i++) m.ram[S.SPR_TAB + 8 * i] = 0;
  const rnd = look.mulberry32(1);
  const cases = [...Object.values(walk.walks).flat(), ...look.stillPoses(walk)];
  let bad = 0, k = 0;
  for (const c of cases) {
    const file = k++ & 1, base = file ? 0x6000 : 0x4000;
    m.ram.set(c.map, S.MAP_RAM);
    for (let r = 0; r < 96; r++) for (let x = 0; x < 16; x++) m.ram[base + ref.rowAddr(48 + r) + 8 + x] = (rnd() * 256) | 0;
    for (let cy = 6; cy < 18; cy++) for (let cx = 8; cx < 24; cx++) m.ram[base + 0x1800 + cy * 32 + cx] = (rnd() * 256) | 0;
    R_call(S, m, file, await t.load('arcade/tests/m8-common.mjs'));
    const got = renderAt(m, S, c, file), b = new Uint8Array(6144);
    ref.drawWalls(b, ref.castFrame(c.map, c, 4), ref.PAT);
    let n = 0;
    for (let r = 0; r < 96; r++) for (let x = 0; x < 16; x++) { const a = ref.rowAddr(48 + r) + 8 + x; if (got.bitmap[a] !== b[a]) n++; }
    for (let i = 0; i < 768; i++) if (attrs[i] && got.attrs[i] !== attrs[i]) n++;
    if (!eq(look.windowColours(got.bitmap, got.attrs), look.windowColours(b, attrs))) n++;
    if (n) bad++;
  }
  return { frames: cases.length, bad };
}
const R_call = (S, m, file, R) => R.callRoutine(m, S.vm_attr_view, { a: file });

/** Limit 3's second half: both Vaults runs; every write to a window attribute byte while the view is on, by writer. */
async function vaultsRun(t, bands) {
  const run = await t.load('arcade/spike/ray-eval/look/vaults-run.mjs');
  const F = await t.load('arcade/tests/fast-boot.mjs');
  const Z = await t.load('tsrun/z80.js');
  const S0 = t.syms, want = bandAttrs(bands);
  const { WIN_RUNS, LOSE_RUNS } = await t.load('tests/arcade-m8-vaults-script.mjs');
  const out = {};
  for (const [name, runs] of [['win', WIN_RUNS], ['lose', LOSE_RUNS]]) {
    const { res, S } = run.compileVaults();
    const m = F.bootedMachine(res.dck), M = F.M;
    const stick = []; for (const [v, n] of runs) for (let i = 0; i < n; i++) stick.push(v);
    const rd16 = (a) => m.ram[a] | (m.ram[a + 1] << 8);
    for (let f = 0; f < 400 && rd16(S.HO_MARK) !== S.HO_MARK_VALUE; f++) M.runFrame(m);
    let entries = 0, rayTicks = 0, badHidden = 0, badShown = 0, shownChecked = 0, writes = 0, other = 0, lastRay = -9;
    const writers = {};
    const attrOk = (file) => { for (let i = 192; i < 576; i++) if (want[i] && m.ram[(file ? 0x7800 : 0x5800) + i] !== want[i]) return false; return true; };
    const orig = m.bus.write;
    let armed = false;
    m.bus.write = (addr, v) => {
      const a = addr & 0xFFFF;
      if (armed && m.ram[S.V_RAY] === 1 && ((a >= 0x5800 && a < 0x5B00) || (a >= 0x7800 && a < 0x7B00)) && want[a & 0x3FF]) {
        const pc = m.cpu.pc;
        writes++;
        const who = pc >= S0.vm_attr_view && pc <= S0.BAND_TAB ? 'vm_attr_view (L1 writer)' : `other $${pc.toString(16)}`;
        writers[who] = (writers[who] ?? 0) + 1;
        if (who.startsWith('other')) other++;
      }
      orig(addr, v);
    };
    const fe = res.map.entries.frame;
    for (let f = 0; f < stick.length * 8 + 200; f++) {
      const end = m.frameStart + run.FRAME_T;
      while (m.tstates < end) {
        const pc = m.cpu.pc;
        if (pc === fe) { entries++; armed = true; const v = stick[entries - 1] ?? 0; m.joystick[0] = (~((v & 15) | (v & 16 ? 0x80 : 0))) & 0xFF; m.joystick[1] = 0xFF; }
        if (pc === S.ray_render) {
          rayTicks++;
          if (!attrOk(m.ram[S.V_HIDDEN])) badHidden++;
          if (lastRay === entries - 1) { shownChecked++; if (!attrOk(m.ram[S.V_SHADOW_FF] & 1)) badShown++; }   // (not the first ray tick after a switch on)
          lastRay = entries;
        }
        if (m.cpu.halted) break;
        Z.runZ80(m.cpu, m.bus, 1, m);
      }
      M.runFrame(m);
      if (entries >= stick.length) break;
    }
    out[name] = { rayTicks, badHidden, shownChecked, badShown, writes, other, writers };
  }
  return out;
}

const result = { cands: {} };
if (!process.argv.includes('--faults')) {
  const base = tree('base', []);
  check(eq(base.image, productionImage()), 'the unpatched tree\'s runtime is byte-identical to production v4');
  const b = await poses(base, null);
  check(b.bad === 0, `unpatched copy: ${b.renders} renders equal the reference`);
  const baseRom = romReport(base.syms);
  // one-off costs on the unpatched copy: the boot writer (ray_attrs, needs IX = view_desc) and the one-file writer
  const attrsT = async (t) => {
    const L = await t.load('arcade/spike/ray-eval/e0/lib.mjs'), M = L.machine(L.mapDef('m16'), 4), S = M.S;
    const saved = M.m.cpu.ix; const vd = M.m.bus.read(S.GAME_VIEWDESC) | (M.m.bus.read(S.GAME_VIEWDESC + 1) << 8); M.m.cpu.ix = vd;
    const boot = L.R.callRoutine(M.m, S.ray_attrs, { sentinels: false }).t; M.m.cpu.ix = saved;
    return { boot, file0: L.R.callRoutine(M.m, S.vm_attr_view, { a: 0 }).t, file1: L.R.callRoutine(M.m, S.vm_attr_view, { a: 1 }).t };
  };
  result.baseAttrsT = await attrsT(base);
  result.baseRom = baseRom;
  console.log(`v4: ray_attrs (boot) ${fmt(result.baseAttrsT.boot)} T, vm_attr_view ${fmt(result.baseAttrsT.file0)} / ${fmt(result.baseAttrsT.file1)} T; RT_END $${baseRom.rtEnd.toString(16)}, ${baseRom.free} B free`);
  for (const name of NEW) {
    console.log(`\n== ${name}`);
    const t = tree(name, l1Patches(name));
    const p = await poses(t, CANDS[name]);
    check(p.bad === 0, `limit 1, E0: ${p.renders} renders, garbage bitmap and attributes: ${p.bad} differ${p.first ? ' (' + p.first + ')' : ''}`);
    const w = await walkFrames(t, CANDS[name]);
    check(w.bad === 0, `limit 1, walks and stills (compiled Vaults): ${w.frames} frames, ${w.bad} differ`);
    let diff = 0, max = 0;
    for (const [k, v] of p.times) { const d = v - b.times.get(k); if (d) diff++; max = Math.max(max, Math.abs(d)); }
    check(diff === 0, `limit 3, ray_render T against the unpatched copy: ${diff} of ${p.times.size} poses differ (largest ${max} T)`);
    const v = await vaultsRun(t, CANDS[name]);
    for (const [run, o] of Object.entries(v)) check(o.other === 0 && o.badHidden === 0 && o.badShown === 0 && o.rayTicks > 300,
      `limit 3, Vaults ${run}: ${o.rayTicks} ray ticks; hidden file wrong ${o.badHidden}, shown file wrong ${o.badShown} of ${o.shownChecked}; window attribute writes with the view on ${o.writes}, by other code ${o.other} ${JSON.stringify(o.writers)}`);
    const a = await attrsT(t);
    check(a.boot <= result.baseAttrsT.boot && a.file0 - result.baseAttrsT.file0 <= 1000 && a.file1 - result.baseAttrsT.file1 <= 1000,
      `limit 4: boot writer ${fmt(a.boot)} T (${a.boot - result.baseAttrsT.boot >= 0 ? '+' : ''}${a.boot - result.baseAttrsT.boot}), one file ${fmt(a.file0)} / ${fmt(a.file1)} T (${a.file0 - result.baseAttrsT.file0} / ${a.file1 - result.baseAttrsT.file1})`);
    const rom = romReport(t.syms), grow = rom.rtEnd - baseRom.rtEnd;
    const mods = Object.entries(rom.mods).filter(([k, s]) => s !== baseRom.mods[k]).map(([k, s]) => `${k} ${s - baseRom.mods[k] >= 0 ? '+' : ''}${s - baseRom.mods[k]}`);
    check(grow <= 64, `limit 5: RT_END ${grow >= 0 ? '+' : ''}${grow} B (${rom.free} B free after it); modules: ${mods.join(', ') || 'none'}`);
    result.cands[name] = { renders: p.renders, bad: p.bad, walk: w, tDiffer: diff, vaults: v, attrsT: a, romGrow: grow, free: rom.free, mods };
  }
}
console.log('\n== limit 2: seeded faults (the check must report differences)');
for (const fault of ['byte', 'rows']) {
  const t = tree(`fault-${fault}`, l1Patches('fog', fault));
  const p = await poses(t, CANDS.fog, { lists: ['m16'], colws: [4], stopAtFirst: true });
  const poseBad = p.poseBad;
  check(poseBad > 0, `fault "${fault}": ${poseBad > 0 ? 'detected by the per-pose picture comparison' : 'NOT detected by the per-pose comparison'} (also after boot: ${p.bootBad} files; first: ${p.first})`);
}
mkdirSync(BUILD, { recursive: true });
if (!process.argv.includes('--faults')) writeFileSync(join(BUILD, 'check.json'), JSON.stringify(result, null, 1));
console.log(failed ? `\n${failed} checks FAILED` : '\nevery check passed');
process.exit(failed ? 1 : 0);
