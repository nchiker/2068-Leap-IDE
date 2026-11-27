"use strict";
// watch-lib.mjs -- run compiled Vaults on a runtime (default arcade/build/v4) on TSRun, one instruction at a time from the cartridge's ENTRY, and
// record every CPU memory access (TSRun's CPU fetches, reads and writes all go through m.bus.read / m.bus.write; video fetches do not) by phase:
//   boot   ENTRY .. the first WORK_START          ray    afterwards while V_RAY = 1 (the live byte, so a scene switch is split where it happens)
//   noray  afterwards while V_RAY = 0
// Accesses of $4000-$7FFF while DOCK chunk 2 / 3 is mapped are the cartridge, not RAM, and are skipped (Vaults banks nothing).
// A watch proves only what these runs exercised.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { bootedMachine } from '../../../tests/fast-boot.mjs';
import { compile } from '../../../../src/lang/arcade/arcade-compile.js';
import { VAULTS_SRC, VAULTS_ASSETS } from '../../../../tests/arcade-m8-vaults-harness.mjs';
import { WIN_RUNS, LOSE_RUNS } from '../../../../tests/arcade-m8-vaults-script.mjs';
import { report } from './byte-report.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const M = await import(pathToFileURL(join(ROOT, 'tsrun/machine.js')).href);
const Z = await import(pathToFileURL(join(ROOT, 'tsrun/z80.js')).href);

const total = (runs) => runs.reduce((n, [, c]) => n + c, 0);
const stickOf = (runs) => { const a = []; for (const [v, n] of runs) for (let i = 0; i < n; i++) a.push(v); return (t) => a[t - 1] ?? 0; };
/** idle: no input for 600 ticks (title 135 ticks and demo 135 ticks take turns, so the view is switched off and on several times). */
export const RUNS = {
  win: { ticks: total(WIN_RUNS), stick: stickOf(WIN_RUNS) },
  lose: { ticks: total(LOSE_RUNS), stick: stickOf(LOSE_RUNS) },
  idle: { ticks: 600, stick: () => 0 },
};
const contact = (v) => (~((v & 15) | (v & 16 ? 0x80 : 0))) & 0xFF;

export const PHASES = ['boot', 'ray', 'noray'];
/** flag bits of a byte: read in phase p = 1 << p, written = 1 << (3 + p), executed (instruction start) = 1 << (6 + p). */
export const RD = (p) => 1 << p, WR = (p) => 1 << (3 + p), EX = (p) => 1 << (6 + p);

export function compileVaults(runtimeDir) {
  const json = join(runtimeDir, 'runtime.json');
  const rt = JSON.parse(readFileSync(json, 'utf8'));
  const img = new Uint8Array(readFileSync(join(runtimeDir, rt.image ?? 'runtime.bin')));
  const res = compile(VAULTS_SRC, { runtime: rt, image: img, assets: VAULTS_ASSETS });
  if (res.errors.length) throw new Error('compile: ' + res.errors.map((e) => `${e.line}:${e.col} ${e.message}`).join(' | '));
  return { res, S: { ...rt.symbols, ...rt.constants } };
}

/**
 * Run one of RUNS.  acc: optional accumulator { flags: Uint16Array(65536), who: Map } shared between runs.
 * Returns { ticks: [{ray, vars, screen, win, bitmap, attrs}], flags, who, spMin, switches }.
 */
export function watch(runName, { runtimeDir = join(ROOT, 'arcade/build/v4'), regions = [], acc = null, keepScreens = false } = {}) {
  const { res, S } = compileVaults(runtimeDir);
  const rep = report(join(runtimeDir, 'runtime.sym'));
  const run = RUNS[runName];
  const flags = acc?.flags ?? new Uint16Array(65536);
  const who = acc?.who ?? new Map();             // "region|phase|R or W" -> Set of accessor modules
  const regionOf = new Int16Array(65536).fill(-1);
  regions.forEach((r, i) => { for (let a = r.from; a <= r.to; a++) regionOf[a] = i; });
  const romMod = new Array(0x4000).fill('rom-gap');
  for (const m of rep.mods) for (let a = m.from; a < m.to; a++) romMod[a] = m.name;
  const modOf = (pc) => (pc < 0x4000 ? romMod[pc] : pc >= 0x8000 && pc < 0xC000 ? 'game' : pc >= S.RAY_RAM && pc < S.RAY_MUL_END ? 'ray_ram' : pc >= S.RAY_BCODE && pc < S.RAY_BCODE + S.RAY_BCODE_LEN ? 'bb_code' : 'other');
  const m = bootedMachine(res.dck);
  const rd16 = (a) => m.ram[a] | (m.ram[a + 1] << 8);
  // run the stock ROM up to the cartridge's entry
  for (let i = 0; i < 40_000_000 && !(m.cpu.pc === S.ENTRY && (m.portF4 & 1)); i++) {
    if (m.tstates >= m.frameStart + M.tStatesPerFrame) M.runFrame(m); else Z.runZ80(m.cpu, m.bus, 1, m);
  }
  if (m.cpu.pc !== S.ENTRY) throw new Error('the cartridge entry was not reached');
  let armed = false, working = false, pc = 0, phase = 0, spMin = 0xFFFF, switches = 0, lastRay = null;
  const note = (addr, kind) => {
    const i = regionOf[addr];
    if (i < 0) return;
    const k = `${i}|${phase}|${kind}`;
    let s = who.get(k);
    if (!s) who.set(k, s = new Set());
    s.add(modOf(pc));
  };
  const read = m.bus.read, write = m.bus.write;
  m.bus.read = (a) => {
    a &= 0xFFFF;
    if (armed && !((m.portF4 >> (a >> 13)) & 1)) {
      if (a >= 0x4000) { flags[a] |= RD(phase); note(a, 'R'); }
    } else if (armed && a < 0x4000 && !(a >= pc && a < pc + 4)) flags[a] |= RD(phase);   // a data read from the runtime ROM (not the instruction's own bytes)
    return read(a);
  };
  m.bus.write = (a, v) => {
    a &= 0xFFFF;
    if (armed && a >= 0x4000 && !((m.portF4 >> (a >> 13)) & 1)) { flags[a] |= WR(phase); note(a, 'W'); }
    write(a, v);
  };
  const ticks = [];
  let entries = 0;
  const fe = res.map.entries.frame;
  const end = () => m.frameStart + M.tStatesPerFrame;
  for (let f = 0; f < run.ticks * 8 + 600 && ticks.length < run.ticks; f++) {
    const e = end();
    while (m.tstates < e && ticks.length < run.ticks) {
      const cpu = m.cpu;
      pc = cpu.pc;
      armed = true;
      if (pc === S.WORK_START) working = true;
      phase = !working ? 0 : m.ram[S.V_RAY] ? 1 : 2;
      if (working) {
        if (lastRay !== null && lastRay !== m.ram[S.V_RAY]) switches++;
        lastRay = m.ram[S.V_RAY];
        if (cpu.sp < spMin) spMin = cpu.sp;
      }
      if (!((m.portF4 >> (pc >> 13)) & 1) || pc < 0x4000) flags[pc] |= EX(phase);
      if (pc === fe) { entries++; m.joystick[0] = contact(run.stick(entries)); m.joystick[1] = contact(0); }
      if (pc === S.TICK_REQUEST) {
        const base = m.ram[S.V_HIDDEN] ? 0x6000 : 0x4000;
        const screen = m.ram.slice(base, base + 0x1B00);
        const state = Buffer.concat([Buffer.from(m.ram.subarray(0xE200, 0xEA00)), Buffer.from(m.ram.subarray(S.BB_TAB, S.BB_TAB + 64))]);
        ticks.push({ ray: m.ram[S.V_RAY], screen: keepScreens ? screen : null, state: createHash('md5').update(state).digest('hex'),
          hash: createHash('md5').update(screen).digest('hex'), map: createHash('md5').update(m.ram.subarray(S.MAP_RAM, S.MAP_RAM + 1024)).digest('hex') });
      }
      if (cpu.halted) break;
      Z.runZ80(cpu, m.bus, 1, m);
    }
    armed = false;
    M.runFrame(m);
  }
  if (ticks.length < run.ticks) throw new Error(`${runName}: only ${ticks.length} of ${run.ticks} ticks ran`);
  return { ticks, flags, who, spMin, switches, S, res, rep, canary: rd16(S.STACK_CANARY) };
}
