"use strict";
// S4 check 5: every variant on the real runtime v4 against the reference interpreter, tick by tick, with the method of
// tests/arcade-m8-differential.mjs (SEEN / DEPTH are fed the runtime's own BB_TAB); and the variants' own rules.  Exit 1 on a failure.
//   node verify.mjs > verify-output.txt
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { HERE, ROOT, SYM, VAULTS_ASSETS, build, run, arenas, fight, FIGHT_TICKS, SCRIPTS, RUN_SCRIPTS, bootedMachine, M, maxOf } from './lib.mjs';
import { VARIANTS, S1_WRONG } from './variants.mjs';
const { parse } = await import(join(ROOT, 'src/lang/arcade/arcade-parse.js'));
const { interpret } = await import(join(ROOT, 'src/lang/arcade/arcade-interp.js'));
const { diffV4 } = await import(join(ROOT, 'tests/arcade-m8-common.mjs'));

let failed = 0;
const check = (ok, text) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); if (!ok) failed++; };
const s16 = (v) => ((v & 0xFFFF) ^ 0x8000) - 0x8000;
const contact = (v) => (~((v & 15) | (v & 16 ? 0x80 : 0))) & 0xFF;

/** snaps[k] = the state when PROC FRAME is entered for tick k + 1 (as the differential test samples it). */
function snapshots(res, { ticks, stick }) {
  const m = bootedMachine(res.dck), rd16 = (a) => m.ram[a] | (m.ram[a + 1] << 8);
  const nInst = Math.max(res.gen.v2.ninst, 4);
  const snap = () => ({
    vars: Object.fromEntries(Object.entries(res.map.vars).map(([k, a]) => [k, s16(rd16(a))])),
    arrays: Object.fromEntries(Object.entries(res.map.arrays).map(([k, { addr, n }]) => [k, Array.from({ length: n + 1 }, (_, i) => s16(rd16(addr + 2 * i)))])),
    sprites: Array.from({ length: nInst }, (_, i) => { const e = SYM.SPR_TAB + SYM.SPR_ENT * i; return { visible: m.ram[e], asset: m.ram[e + 1], x: s16(rd16(e + 2)), y: s16(rd16(e + 4)), frame: m.ram[e + 6] }; }),
    wallRam: m.ram.slice(SYM.WORLD_RAM, SYM.WORLD_RAM + 1024),
    pose: SYM.V_POSE !== undefined ? { x: rd16(SYM.V_POSE), y: rd16(SYM.V_POSE + 2), a: m.ram[SYM.V_POSE + 4] } : null,
    bb: Array.from({ length: 16 }, (_, i) => ({ depth: rd16(SYM.BB_TAB + SYM.BB_ENT * i), col: rd16(SYM.BB_TAB + SYM.BB_ENT * i + 2) })),
  });
  const out = [];
  for (let f = 0; f < 400 && rd16(SYM.HO_MARK) !== SYM.HO_MARK_VALUE; f++) M.runFrame(m);
  const fe = res.map.entries.frame;
  const setInput = (k) => { const v = stick(k); m.joystick[0] = contact(v); m.joystick[1] = contact(0); };
  setInput(1);
  const origRead = m.bus.read;
  m.bus.read = function (a) {
    if (a === fe && out.length < ticks + 1 && m.cpu.pc === fe) { out.push(snap()); setInput(out.length); }
    return origRead.call(this, a);
  };
  for (let f = 0; f < 400 + (ticks + 3) * 4 * 6 && out.length < ticks + 1; f++) M.runFrame(m);
  if (out.length < ticks + 1) throw new Error(`only ${out.length} of ${ticks + 1} samples`);
  return out;
}
/** The interpreter of `src`, fed the BB_TAB of the machine run `snaps`, compared with it.  -> null or the first difference.  `keep`: compare
 *  only the variables the interpreter has (for a variant with new variables against the unchanged source and the other way round). */
function against(src, snaps, { ticks, stick }, keep = false) {
  const billboard = (t, i) => { const b = snaps[t - 1]?.bb[i]; return b ? { depth: b.depth, col: b.col } : undefined; };
  const want = interpret(parse(src).ast, { version: 4, ticks, assets: VAULTS_ASSETS, stick, keys: () => false, billboard, maxSteps: 4_000_000_000 });
  const trim = (got, w) => (keep ? { ...got, vars: Object.fromEntries(Object.entries(got.vars).filter(([k]) => k in w.vars)) } : got);
  let d = diffV4(trim(snaps[0], want.init), want.init, 'after INIT');
  for (let t = 1; !d && t <= ticks; t++) d = diffV4(trim(snaps[t], want.ticks[t - 1]), want.ticks[t - 1], `after tick ${t}`);
  return { d, want };
}
function randomStick(seed, ticks) {
  let s = seed;
  const rnd = (n) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor(s / 65536) % n; };
  const v = [];
  let cur = 0;
  for (let t = 1; t <= ticks; t++) {
    if (t % 8 === 0) { do { cur = rnd(32); } while ((cur & 15) === 15); if (rnd(2)) cur = (cur | 1) & ~2; }
    v.push(t < 17 ? 0 : t === 17 ? 16 : cur);
  }
  return (t) => v[t - 1] ?? 0;
}
const RANDOM = [11, 22, 33].map((seed) => ({ name: `random ${seed}`, ticks: 600, stick: randomStick(seed, 600) }));

mkdirSync(join(HERE, 'build'), { recursive: true });
console.log('S4 verification: real runtime v4 against the reference interpreter, tick by tick\n');
for (const [name, v] of Object.entries(VARIANTS)) {
  writeFileSync(join(HERE, 'build', `vaults-${name}.arc`), v.src);
  const res = build(v.src);
  check((res.warnings ?? []).length === 0, `${name}: compiles with no errors and ${(res.warnings ?? []).length} warnings (game code ${res.usage.code} B, game area used ${res.usage.gameArea.used} B, variables ${res.usage.varBytes} B)`);
  let ticksTotal = 0, bad = [], ident = [], capBad = 0, capTicks = 0, shotOver = 0, moveMax = 0, maxAwake = 0;
  const cases = [...RUN_SCRIPTS, ...RANDOM].map((c) => ({ ...c, src: v.src, orig: VARIANTS.orig.src, res }));
  for (const A of arenas()) {
    const src = fight(v.src, A, v.awake), fres = build(src);
    for (const [sn, stick] of Object.entries(SCRIPTS)) cases.push({ name: `fight ${A.name} ${sn}`, ticks: FIGHT_TICKS, stick, src, orig: fight(VARIANTS.orig.src, A), res: fres, isFight: true });
  }
  for (const c of cases) {
    const snaps = snapshots(c.res, c);
    const a = against(c.src, snaps, c);
    if (a.d) bad.push(`${c.name}: ${a.d}`);
    ticksTotal += c.ticks;
    if (v.identical) { const b = against(c.orig, snaps, c, true); if (b.d) ident.push(`${c.name}: ${b.d}`); }
    const awakeOf = (s) => s.arrays.EA.filter((e, i) => e && s.arrays.EH[i] > 0).length;
    for (let t = 1; t < snaps.length; t++) {
      if (snaps[t].vars.ST !== 1) continue;
      const a0 = awakeOf(snaps[t - 1]), a1 = awakeOf(snaps[t]);
      maxAwake = Math.max(maxAwake, a1);
      if (v.cap) {
        // a shot hit: some wraith's health went down in this tick (under FIGHT it is restored at the start of PLAYTICK, so compare with 3)
        const hit = c.isFight ? snaps[t].arrays.EH.some((h) => h < 3) : snaps[t].arrays.EH.some((h, i) => h < snaps[t - 1].arrays.EH[i]);
        capTicks++;
        if (!hit && a1 > a0 && a1 > v.cap) capBad++;
        if (hit && a1 > v.cap) shotOver++;
      }
    }
    if (v.oneMove) for (const x of run(c.res, c)) moveMax = Math.max(moveMax, x.frame?.calls['PLAY.MOVEEN'] ?? 0);
  }
  check(bad.length === 0, `${name}: equal to the interpreter of its own source on all ${cases.length} runs, ${ticksTotal} ticks (win, lose, 3 random, ${cases.length - 5} fight)${bad.length ? ': ' + bad.slice(0, 3).join(' | ') : ''}`);
  if (v.identical) check(ident.length === 0, `${name}: its machine runs also equal the UNCHANGED game's interpreter on every tick${ident.length ? ': ' + ident.slice(0, 3).join(' | ') : ''}`);
  if (v.cap) check(capBad === 0, `${name}: on ${capTicks} ticks in play, the awake living wraiths never rose above ${v.cap} without a shot hit (${capBad} bad; ticks above ${v.cap} with a hit: ${shotOver}; most awake seen: ${maxAwake})`);
  if (v.oneMove) check(moveMax === 1, `${name}: at most ${moveMax} MOVEEN call in any tick, counted on the machine over all runs`);
}

console.log('\nThe check can fail:');
for (const [name, v] of Object.entries(VARIANTS)) {
  if (name === 'orig' || v.identical) continue;
  let first = null;
  for (const c of RUN_SCRIPTS) { const d = against(VARIANTS.orig.src, snapshots(build(v.src), c), c, true).d; if (d) { first = `${c.name} ${d}`; break; } }
  check(first !== null, `${name}'s machine run against the unchanged game's interpreter differs: ${first ?? 'NO DIFFERENCE'}`);
}
{
  const res = build(S1_WRONG);
  let first = null;
  const cases = [...RUN_SCRIPTS.map((c) => ({ ...c, res, orig: VARIANTS.orig.src }))];
  for (const A of arenas()) for (const [sn, stick] of Object.entries(SCRIPTS)) cases.push({ name: `fight ${A.name} ${sn}`, ticks: FIGHT_TICKS, stick, res: build(fight(S1_WRONG, A)), orig: fight(VARIANTS.orig.src, A) });
  for (const c of cases) { const d = against(c.orig, snapshots(c.res, c), c, true).d; if (d) { first = `${c.name}: ${d}`; break; } }
  check(first !== null, `the deliberately wrong S1 differs from the unchanged game: ${first ?? 'NO DIFFERENCE'}`);
}
console.log(failed ? `\nFAIL: ${failed} checks` : '\nPASS: every check');
process.exit(failed ? 1 : 0);
