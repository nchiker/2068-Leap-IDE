#!/usr/bin/env node
"use strict";
// switch-check.mjs -- RT_VIEWMODE of a cut build (stage 2 or 3 rewrote it, and the production m14 suite stops at its phase pool checks before it
// reaches the switch's register and interrupt tests).  In a booted view game with six sprite instances, for OFF (boot tick and later) and ON:
//   * IX, IY, AF', BC', DE', HL' and SP are kept (sentinels), interrupts off;
//   * the same with an interrupt after every instruction: kept, interrupts never switched off, the handler returns, the same RAM as uninterrupted;
//   * nothing is written but V_RAY, V_RAYOFF, V_RAYATTR, the view's 24 dirty bytes of each file, the view's attributes (and the stack).
// The picture after switches is covered by m14's three no-sprite-instance v4 games and the Vaults comparison (vaults-compare.mjs).
//   node arcade/spike/ray-eval/mem/m1/switch-check.mjs <stage>       (build the tree first: run-checks.mjs <stage> m8-runtime-api)
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');
const stage = Number(process.argv[2]);
const tree = join(ROOT, `arcade/build/ray-eval-m1/stage-${stage}`);
const R = await import(pathToFileURL(join(tree, 'arcade/tests/m8-common.mjs')).href);
const Z = await import(pathToFileURL(join(ROOT, 'tsrun/z80.js')).href);
const M = R.M;
const S = R.runtime().syms;
const art = R.randomAsset({ chance: () => true, int: () => 0 }, 16, 16, 1, 1);
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`); };

const SENT = { a2: 0x11, f2: 0x22, b2: 0x33, c2: 0x44, d2: 0x55, e2: 0x66, h2: 0x77, l2: 0x88, xh: 0x99, xl: 0xAA, yh: 0xBB, yl: 0xCC };
function call(m, addr, a, irq) {
  const cpu = m.cpu, RET = 0x0060, saved = { ...cpu };
  Object.assign(cpu, SENT);
  cpu.a = a; cpu.halted = false; cpu.eiDelay = false; cpu.iff1 = irq; cpu.iff2 = irq;
  const sp0 = cpu.sp;
  cpu.sp = (sp0 - 2) & 0xFFFF; m.ram[cpu.sp] = RET & 255; m.ram[cpu.sp + 1] = RET >> 8;
  cpu.pc = addr;
  const writes = new Set(), W = m.bus.write;
  let inIrq = false;
  m.bus.write = (x, v) => { if (!inIrq && !((x & 0xFFFF) >= sp0 - 64 && (x & 0xFFFF) < sp0)) writes.add(x & 0xFFFF); W(x, v); };
  const bad = [];
  let n = 0, steps = 0;
  while (cpu.pc !== RET && steps++ < 1e6) {
    Z.runZ80(cpu, m.bus, 1, m);
    if (cpu.pc === RET || !irq) continue;
    if (!cpu.iff1) { if (bad.length < 3) bad.push('interrupts off at ' + R.hex(cpu.pc)); continue; }
    if (cpu.eiDelay) continue;
    const pc0 = cpu.pc, spAt = cpu.sp;
    n++; inIrq = true;
    Z.irqZ80(cpu, m.bus);
    let k = 0;
    while (!(cpu.pc === pc0 && cpu.sp === spAt) && k++ < 5000) Z.runZ80(cpu, m.bus, 1, m);
    inIrq = false;
    if (k >= 5000) { bad.push('the interrupt handler did not return'); break; }
  }
  m.bus.write = W;
  const returned = cpu.pc === RET;
  const kept = Object.keys(SENT).every((k) => cpu[k] === SENT[k]) && cpu.sp === sp0;
  Object.assign(cpu, saved);
  return { returned, kept, n, bad, writes, ram: m.ram.slice() };
}

const allowed = new Set([S.V_RAY, S.V_RAYOFF, S.V_RAYATTR]);
for (const d of [0xD400, 0xD500]) for (let r = 6; r < 18; r++) { allowed.add(d + r * 4 + 1); allowed.add(d + r * 4 + 2); }
for (const b of [0x5800, 0x7800]) for (let r = 6; r < 18; r++) for (let c = 8; c < 24; c++) allowed.add(b + r * 32 + c);
if (stage < 2) for (const [from, len] of [[S.AST, 128], [0xE1C0, 64], [0xCD00, 256], [0xEE00, 3200], [0xD700, 256]]) for (let x = from; x < from + len; x++) allowed.add(x);   // production's switch also rewrites the asset records and builds the NOVIEW pool
// IRQ-handler writes are excluded above; these are the runtime's variables the handler may change, excluded from the RAM comparison
const isrOwned = (a) => (a >= 0xE000 && a < 0xE010) || (a >= S.V_FRAMES && a < S.V_FRAMES + 2) || a === S.V_SYNC || a === S.V_SHADOW_FF || (a >= 0xFB02 && a < 0xFF00) || (a >= 0xFF00 && a < 0xFF2B);

const g = R.rayGame({ view: { colw: 4, mw: 16, mh: 16, cells: R.spikeMap(16), top: 0x45, bottom: 0x4E }, assets: [art], insts: [0, 0, 0, 0, 0, 0] });
const m = R.bootIdle(g, 12);
console.log(`RT_VIEWMODE of the stage ${stage} build`);
const snap = () => ({ ram: m.ram.slice(), cpu: { ...m.cpu }, t: m.tstates });
const put = (s) => { m.ram.set(s.ram); Object.assign(m.cpu, s.cpu); m.tstates = s.t; };
const one = (label, a) => {
  const s = snap();
  const plain = call(m, S.RT_VIEWMODE, a, false);
  put(s);
  const irq = call(m, S.RT_VIEWMODE, a, true);
  let diff = 0;
  for (let i = 0x4000; i < 0x10000; i++) if ((i < 0x8000 || i >= 0xC000) && !isrOwned(i) && plain.ram[i] !== irq.ram[i]) diff++;
  const stray = [...plain.writes].filter((x) => !allowed.has(x));
  check(`${label}: returns; IX, IY, AF', BC', DE', HL', SP kept (${plain.writes.size} bytes written, none outside the allowed set)`, plain.returned && plain.kept && stray.length === 0, stray.slice(0, 6).map((x) => R.hex(x)).join(' '));
  check(`${label}: an interrupt after every instruction (${irq.n}): registers kept, interrupts never off, same RAM`, irq.returned && irq.kept && irq.bad.length === 0 && diff === 0 && irq.n > 0, [...irq.bad, diff ? diff + ' bytes differ' : ''].filter(Boolean).join('; '));
  put(s); call(m, S.RT_VIEWMODE, a, false);          // leave the machine switched
};
one('OFF', 0);
check('after OFF: V_RAY 0, V_RAYOFF 1', m.ram[S.V_RAY] === 0 && m.ram[S.V_RAYOFF] === 1);
for (let f = 0; f < 6; f++) M.runFrame(m);
for (let i = 0; i < 3e6 && m.cpu.pc !== S.TICK_LOOP; i++) Z.runZ80(m.cpu, m.bus, 1, m);
one('ON', 1);
check('after ON: V_RAY 1, V_RAYOFF 0', m.ram[S.V_RAY] === 1 && m.ram[S.V_RAYOFF] === 0);
// the boot form of OFF: no tick has run (V_TICKS 0), so both files' view attributes go back to BG_ATTR
m.ram[S.V_TICKS] = 0; m.ram[S.V_TICKS + 1] = 0;
one('OFF before the first tick (V_TICKS 0)', 0);
console.log(`${fail ? 'FAIL' : 'PASS'}: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
