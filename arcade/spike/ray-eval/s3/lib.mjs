"use strict";
// S3 shared code: the JS reference of ray_render with an optional cap on the billboards' hgt, the exact measurement of ray_render with the
// billboard part split off, and the capture of every ray_render of a recorded Vaults run.  See CONTRACT.md.
//
// Every function takes the m8-common module `R` of the tree whose runtime is under test (production, or a patched copy under build/).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, '../../../..');
export const NOCAP = 48;                           // HGT never exceeds 48
export const fmt = (v) => Math.round(v).toLocaleString('en-US');
export const maxOf = (a) => a.reduce((s, v) => Math.max(s, v), -Infinity);
export const avg = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);

// ---- the reference -------------------------------------------------------------------------------------------------------------
/** projectBB of m8-common with hgt limited to `cap` (tx, ty, the centre column and every rejection unchanged, except hpx = 0). */
export function projectCap(R, inst, a, pose, mapW, mapH, cap) {
  if (inst.x > mapW * 256 - 1 || inst.y > mapH * 256 - 1) return null;
  const p = castPosOf(pose), cs = R.cosa8(pose.a), sn = R.sina8(pose.a), dx = inst.x - p.x, dy = inst.y - p.y;
  const tx = R.tmul(dx, cs) + R.tmul(dy, sn);
  if (tx < 64) return null;
  const hgt = Math.min(cap, R.HGT[Math.min(tx >> 3, 1535)]), hpx = (a.h * hgt) >> 4;
  if (hpx === 0) return null;
  const wpx = hpx + (hpx >> 3) + (hpx >> 5);
  const ustep = a.wb * (R.RECIP[wpx] >> 5), vstep = Math.floor(a.h * R.RECIP[hpx] / 256);
  const ty = R.tmul(dy, cs) - R.tmul(dx, sn), q = R.mulP(tx), aty = Math.abs(ty);
  if ((aty >> 2) >= q) return null;
  const off = Math.floor(64 * aty / q);
  if (off >= 192) return null;
  const sxc = 64 + (ty < 0 ? -off : off), L = sxc - (wpx >> 1);
  return { tx, ty, hgt, hpx, wpx, sxc, L, col: Math.max(0, Math.min(127, sxc)), ustep, vstep };
}
const castPosOf = (pose) => ({ x: Math.max(256, Math.min(31 * 256 - 1, pose.x)), y: Math.max(256, Math.min(31 * 256 - 1, pose.y)), a: pose.a });
/** drawBillboards of m8-common with projectCap.  Also returns per drawn billboard its geometry: shape[] = { i, tx, rows, rays, bytes }. */
export function drawCap(R, bitmap, cast, insts, assets, pose, cap) {
  const { colw } = cast, N = 128 / colw, half = colw >> 1;
  const bb = Array.from({ length: 16 }, () => ({ depth: 0, col: 0xFFFF })), list = [], shape = [];
  insts.forEach((s, i) => {
    if (!s.visible) return;
    const a = assets[s.asset], p = projectCap(R, s, a, pose, 32, 32, cap);
    if (p) list.push({ i, p, a, f: Math.min(s.frame, a.nf - 1) });
  });
  list.sort((u, v) => v.p.tx - u.p.tx || u.i - v.i);
  for (const { i, p, a, f } of list) {
    let drawn = 0;
    const bytes = new Set();
    const top = R.VIEW.HH + p.hgt - p.hpx, bot = R.VIEW.HH + p.hgt - 1;
    for (let j = 0; j < N; j++) {
      const xc = j * colw + half;
      if (xc < p.L || xc >= p.L + p.wpx || !(p.tx < cast.dist[j])) continue;
      const u = Math.floor((xc - p.L) * p.ustep / 256);
      if (xc - p.L > 255) continue;
      drawn++;
      bytes.add(Math.floor(j * colw / 8));
      const cm = R.colMask(colw, j % (8 / colw)), adrX = R.VIEW.X0 + Math.floor(j * colw / 8);
      for (let r = Math.max(0, top); r <= bot; r++) {
        const v = Math.floor((r - top) * p.vstep / 256), row = a.frames[f][v];
        const m = (row.m[u >> 3] >> (7 - (u & 7))) & 1, im = (row.i[u >> 3] >> (7 - (u & 7))) & 1;
        const adr = R.rowAddr(R.VIEW.Y0 + r) + adrX;
        if (!m) bitmap[adr] &= ~cm;
        if (im) bitmap[adr] |= cm;
      }
    }
    if (drawn) { bb[i] = { depth: p.tx, col: p.col }; shape.push({ i, tx: p.tx, rows: bot - Math.max(0, top) + 1, rays: drawn, bytes: bytes.size }); }
  }
  return { bb, shape };
}

// ---- the machine --------------------------------------------------------------------------------------------------------------
export const rd = (m, a) => m.bus.read(a);
export const rd16 = (m, a) => m.bus.read(a) | (m.bus.read(a + 1) << 8);
/** The assets the runtime holds (AST), read from the machine: { h, nf, wb, frames: [[{ m, i }]] }. */
export function machineAssets(S, m, n) {
  return Array.from({ length: n }, (_, k) => {
    const at = S.AST + 16 * k, h = rd(m, at), nf = rd(m, at + 1), ptr = rd16(m, at + 2), wb = rd(m, at + 4), clen = rd16(m, at + 4 + S.AST_CLEN - S.AST_WB);
    const frames = Array.from({ length: nf }, (_, f) => Array.from({ length: h }, (_, r) => {
      const a = ptr + f * clen + r * 2 * wb;
      return { m: Array.from({ length: wb }, (_, b) => rd(m, a + b)), i: Array.from({ length: wb }, (_, b) => rd(m, a + wb + b)) };
    }));
    return { h, nf, wb, frames };
  });
}
/** SPR_TAB bytes -> the reference's instance list. */
export const instsOf = (tab) => Array.from({ length: 16 }, (_, i) => {
  const e = 8 * i;
  return { visible: tab[e] !== 0, asset: tab[e + 1], x: tab[e + 2] | (tab[e + 3] << 8), y: tab[e + 4] | (tab[e + 5] << 8), frame: tab[e + 6] };
});
export function setState(S, m, st, file) {
  const w = (a, v) => { m.ram[a] = v & 255; m.ram[a + 1] = (v >> 8) & 255; };
  w(S.RV_X, st.pose.x); w(S.RV_Y, st.pose.y); m.ram[S.RV_A] = st.pose.a & 255;
  if (st.map) m.ram.set(st.map, S.MAP_RAM);
  if (st.tab) m.ram.set(st.tab, S.SPR_TAB);
  m.ram[S.V_HIDDEN] = file; m.ram[S.V_HOFF] = file ? 0x20 : 0;
}
/** No multiply or quadrant cache can hit: the four wall buffers (E0 amendment 1) and the two billboard buffers (m = |cos| or |sin|). */
export function cold(R, S, m, pose) {
  const fx = pose.x & 255, fy = pose.y & 255, cs = Math.abs(R.cosa8(pose.a)), sn = Math.abs(R.sina8(pose.a));
  for (const [a, v] of [[S.RAY_MULXN, fx], [S.RAY_MULXP, -fx & 255], [S.RAY_MULYN, fy], [S.RAY_MULYP, -fy & 255], [S.RAY_MULC, cs & 255], [S.RAY_MULS, sn & 255]]) { m.ram[a] = (v ^ 0xFF) & 255; m.ram[a + 1] = 0xFF; }
  m.ram[S.R_QUAD] = 0xFF;
}
const SENTINEL = 0xFFFE;
/** Single-step ray_render (interrupts off) -> { total, bb } where bb = T from the entry of ray_bb to its return. */
export function stepRender(R, S, m) {
  const cpu = m.cpu, sp0 = cpu.sp, pc0 = cpu.pc;
  cpu.iff1 = false; cpu.halted = false; cpu.eiDelay = false;
  cpu.sp = (sp0 - 2) & 0xFFFF;
  m.bus.write(cpu.sp, SENTINEL & 0xFF); m.bus.write(cpu.sp + 1, SENTINEL >> 8);
  cpu.pc = S.ray_render;
  const t0 = m.tstates;
  let b0 = null, bsp = 0, bret = 0, bbT = 0, n = 0;
  while (cpu.pc !== SENTINEL) {
    if (cpu.pc === S.ray_bb && b0 === null) { b0 = m.tstates; bsp = cpu.sp; bret = rd16(m, cpu.sp); }
    R.Z.runZ80(cpu, m.bus, 1, m);
    if (b0 !== null && !bbT && cpu.pc === bret && cpu.sp === bsp + 2) bbT = m.tstates - b0;
    if (++n > 3000000) throw new Error('ray_render did not return');
  }
  if (cpu.sp !== sp0 || !bbT) throw new Error('ray_render: broken stack or no ray_bb');
  cpu.pc = pc0;
  return { total: m.tstates - t0, bb: bbT };
}
/**
 * Render the state (pose, map, tab) into display file `file` with the window pre-filled with garbage, and compare the whole display file and
 * BB_TAB with the reference at `cap`.  -> { total, bbT, bad: [texts], bb: machine BB_TAB, shape, cast }
 */
export function renderCheck(R, S, m, st, { file = 0, cap = NOCAP, assets, r, isCold = false, ref = true } = {}) {
  setState(S, m, st, file);
  const base = file ? 0x6000 : 0x4000;
  for (let row = 0; row < 96; row++) for (let k = 0; k < 16; k++) m.ram[base + R.rowAddr(48 + row) + 8 + k] = r.int(0, 255);
  const before = R.dfileOf(m, file);
  if (isCold) cold(R, S, m, st.pose);
  const t = stepRender(R, S, m);
  const after = R.dfileOf(m, file);
  const bbm = Array.from({ length: 16 }, (_, i) => ({ depth: m.ram[S.BB_TAB + 4 * i] | (m.ram[S.BB_TAB + 4 * i + 1] << 8), col: m.ram[S.BB_TAB + 4 * i + 2] | (m.ram[S.BB_TAB + 4 * i + 3] << 8) }));
  const bad = [];
  let shape = null, cast = null, bitmap = null;
  if (ref) {
    const map = st.map ?? m.ram.slice(S.MAP_RAM, S.MAP_RAM + 1024), colw = m.ram[S.VD_COLW];
    cast = R.castFrame(map, st.pose, colw);
    const exp = Uint8Array.from(before.bitmap);
    R.drawWalls(exp, cast);
    const d = drawCap(R, exp, cast, instsOf(st.tab ?? m.ram.slice(S.SPR_TAB, S.SPR_TAB + 128)), assets, st.pose, cap);
    shape = d.shape;
    const nb = R.diffCount(exp, after.bitmap), na = R.diffCount(before.attrs, after.attrs);
    if (nb) bad.push(`bitmap ${nb} bytes`);
    if (na) bad.push(`attributes ${na} bytes`);
    const j = d.bb.findIndex((e, i) => e.depth !== bbm[i].depth || e.col !== bbm[i].col);
    if (j >= 0) bad.push(`BB_TAB[${j}] machine ${JSON.stringify(bbm[j])} reference ${JSON.stringify(d.bb[j])}`);
    bitmap = after.bitmap;
  }
  return { total: t.total, bbT: t.bb, bad, bb: bbm, shape, cast, bitmap: bitmap ?? after.bitmap };
}

// ---- the recorded Vaults runs ----------------------------------------------------------------------------------------------------
const contact = (v) => (~((v & 15) | (v & 16 ? 0x80 : 0))) & 0xFF;
/**
 * Run compiled Vaults (`res`) on the real runtime with `stick(k)`; capture every ray_render: { tick, pose, tab, map, t (T inside the running
 * game, interrupt time excluded), bbIn (ray_bb's part) }.  Also -> ticks[]: { n, t (whole tick), render, probe: probe(m) at its end }.
 */
export async function capture(R, S, res, { ticks, stick, probe = null }) {
  const { bootedMachine } = await import(join(ROOT, 'arcade/tests/fast-boot.mjs'));
  const M = R.M, FRAME_T = R.FRAME_T;
  const boot = () => {
    const m = bootedMachine(res.dck);
    for (let f = 0; f < 400 && rd16(m, S.HO_MARK) !== S.HO_MARK_VALUE; f++) M.runFrame(m);
    return m;
  };
  const m = boot(), fe = res.map.entries.frame;
  const calls = [], out = [];
  let inIsr = false, isrT0 = 0, isrAcc = 0, w0 = null, entries = 0, r0 = null, b0 = null;
  for (let f = 0; f < ticks * 8 + 100 && out.length < ticks; f++) {
    const end = m.frameStart + FRAME_T;
    while (m.tstates < end) {
      const cpu = m.cpu, pc = cpu.pc;
      const isr = (pc >= S.ISR && pc < S.ISR_END) || (pc >= S.SND_S && pc < S.SND_E) || (inIsr && pc >= S.SND_XS && pc < S.SND_E);
      if (isr && !inIsr) { inIsr = true; isrT0 = m.tstates - 13; } else if (!isr && inIsr) { inIsr = false; isrAcc += m.tstates - isrT0; }
      if (!inIsr) {
        if (pc === S.WORK_START) w0 = { t0: m.tstates, render: null };
        if (pc === fe && w0) { entries++; const v = stick(entries); m.joystick[0] = contact(v); m.joystick[1] = contact(0); }
        if (pc === S.ray_render && !r0) {
          r0 = { t0: m.tstates, i0: isrAcc, sp: cpu.sp, ret: rd16(m, cpu.sp), tick: entries,
            pose: { x: rd16(m, S.RV_X), y: rd16(m, S.RV_Y), a: m.ram[S.RV_A] }, tab: m.ram.slice(S.SPR_TAB, S.SPR_TAB + 128), map: m.ram.slice(S.MAP_RAM, S.MAP_RAM + 1024) };
        } else if (r0) {
          if (pc === S.ray_bb && !b0) b0 = { t0: m.tstates, i0: isrAcc, sp: cpu.sp, ret: rd16(m, cpu.sp) };
          else if (b0 && !b0.t && pc === b0.ret && cpu.sp === b0.sp + 2) b0.t = m.tstates - b0.t0 - (isrAcc - b0.i0);
          if (pc === r0.ret && cpu.sp === r0.sp + 2) {
            const c = { tick: r0.tick, pose: r0.pose, tab: r0.tab, map: r0.map, t: m.tstates - r0.t0 - (isrAcc - r0.i0), bbIn: b0?.t ?? 0 };
            calls.push(c); if (w0) w0.render = c; r0 = null; b0 = null;
          }
        }
        if (pc === S.WORK_END && w0) { out.push({ n: entries, t: m.tstates - w0.t0, render: w0.render, probe: probe ? probe(m) : null }); w0 = null; }
      }
      if (cpu.halted) break;
      R.Z.runZ80(cpu, m.bus, 1, m);
    }
    M.runFrame(m);
  }
  return { calls, ticks: out };
}
/** A fresh machine run to the entry of the game's first ray_render (the same inputs as `capture`). */
export async function replayMachine(R, S, res, stick) {
  const { bootedMachine } = await import(join(ROOT, 'arcade/tests/fast-boot.mjs'));
  const M = R.M, m = bootedMachine(res.dck), fe = res.map.entries.frame;
  for (let f = 0; f < 400 && rd16(m, S.HO_MARK) !== S.HO_MARK_VALUE; f++) M.runFrame(m);
  let entries = 0;
  for (let f = 0; f < 2000; f++) {
    const end = m.frameStart + R.FRAME_T;
    while (m.tstates < end) {
      if (m.cpu.pc === S.ray_render) return m;
      if (m.cpu.pc === fe) { entries++; const v = stick(entries); m.joystick[0] = contact(v); m.joystick[1] = contact(0); }
      if (m.cpu.halted) break;
      R.Z.runZ80(m.cpu, m.bus, 1, m);
    }
    M.runFrame(m);
  }
  throw new Error('no ray_render reached');
}
export const readAsset = (name) => JSON.parse(readFileSync(join(ROOT, name), 'utf8'));
