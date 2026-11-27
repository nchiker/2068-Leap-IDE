"use strict";
// E0 shared code: the three maps, one booted v4 machine per (map, colw), the exact measurement of ray_render with its split by program
// counter, and the compare against the JS reference (arcade/tests/m8-common.mjs).  See CONTRACT.md.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../../../tests/m8-common.mjs';
import { rng } from '../../../tests/m3-scenes.mjs';
export { R, rng };

export const HERE = dirname(fileURLToPath(import.meta.url));
const ASSETS = JSON.parse(readFileSync(join(HERE, '../../../examples/vaults.assets.json'), 'utf8'));

export const LISTS = ['m16', 'm32', 'vaults'];
export const COLWS = [4, 2];
export const N_POSES = 400;

/** { name, w, h, cells (game cells, row-major), map (the 32-stride array the loader makes), empty: [[cx, cy]] } */
export function mapDef(name) {
  let w, h, cells;
  if (name === 'vaults') ({ w, h, cells } = ASSETS.maps.vl_maze);
  else { w = h = name === 'm16' ? 16 : 32; cells = R.spikeMap(w); }
  cells = Uint8Array.from(cells);
  const map = R.loadMap(R.rleEncode(cells), w, h), empty = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!map[y * 32 + x]) empty.push([x, y]);
  return { name, w, h, cells, map, empty, sha: createHash('sha256').update(cells).digest('hex').slice(0, 16) };
}
export const isLegal = (def, p) => Number.isInteger(p.x) && Number.isInteger(p.y) && p.x >= 0 && p.y >= 0 && p.x < def.w * 256 && p.y < def.h * 256
  && p.a >= 0 && p.a < 256 && !def.map[(p.y >> 8) * 32 + (p.x >> 8)];
export const keyOf = (p) => p.x * 16777216 + p.y * 256 + p.a;

// ---- the split by program counter ---------------------------------------------------------------------------------------------
export const SUBS = ['setup', 'castLoop', 'rayOne', 'axis', 'mulRt', 'dda', 'hit', 'compose', 'chain', 'rst', 'other'];
export const GROUPS = { setup: ['setup'], cast: ['castLoop', 'rayOne', 'axis', 'mulRt', 'dda', 'hit'], draw: ['compose', 'chain', 'rst'], other: ['other'] };
function classTable(S) {
  const t = new Uint8Array(65536).fill(255);
  const set = (sub, from, to) => {
    if (!(from >= 0 && to > from)) throw new Error(`bad range for ${sub}: ${from}..${to} (a symbol is missing or moved)`);
    for (let a = from; a < to; a++) { if (t[a] !== 255) throw new Error(`ranges overlap at ${a}`); t[a] = SUBS.indexOf(sub); }
  };
  set('other', S.ray_render, S.ray_setup);
  set('other', S.ray_bb, S.ray_bb + 5);            // LD A,(V_NINST) / OR A / RET Z (no instances)
  set('setup', S.ray_setup, S.ray_cast);
  set('setup', S.gen_muls, S.mul8x16);
  set('setup', S.neg_hl, S.neg_de);
  set('castLoop', S.ray_cast, S.ray_one);
  set('rayOne', S.ray_one, S.axis);                // ray_one and dda_patch
  set('axis', S.axis, S.gen_muls);
  set('hit', S.HITX, S.rw_column);
  set('dda', S.DDA, S.BT_FI);
  set('mulRt', S.RAY_MULXN, S.RAY_MULC);
  set('compose', S.rw_column, S.PAT_DEFAULT);      // rw_column, rw_go, rw_done
  set('chain', S.CHAIN, S.DDA);
  set('rst', S.M_RSTE_S, S.M_RSTE_E);
  set('rst', S.M_RSTO_S, S.M_RSTO_E);
  return t;
}

// ---- the machine ----------------------------------------------------------------------------------------------------------------
const SENTINEL = 0xFFFE;
/** A booted v4 machine holding `def`'s map with colw-pixel columns. */
export function machine(def, colw) {
  const game = R.rayGame({ view: { colw, mw: def.w, mh: def.h, cells: def.cells } });
  const m = R.bootIdle(game, 3), S = game.syms;
  for (let i = 0; i < 1024; i++) if (m.ram[S.MAP_RAM + i] !== def.map[i]) throw new Error(`MAP_RAM differs from the reference at ${i}`);
  if (m.ram[S.V_NINST] !== 0) throw new Error('billboard instances present');
  const cls = classTable(S), acc = new Float64Array(SUBS.length);
  /** No cache can hit for `pose` (CONTRACT.md amendment 1): each of the four multiply buffers holds an m that is not the pose's (gen_mul
   *  leaves at its first compare, as after a previous frame with another fraction), its kind byte and R_QUAD are $FF. */
  const cold = (pose) => {
    const fx = pose.x & 255, fy = pose.y & 255;           // (the maps' poses are never moved by the cast's clamp: empty cells are inside 1..30)
    for (const [a, v] of [[S.RAY_MULXN, fx], [S.RAY_MULXP, -fx & 255], [S.RAY_MULYN, fy], [S.RAY_MULYP, -fy & 255]]) { m.ram[a] = v ^ 0xFF; m.ram[a + 1] = 0xFF; }
    m.ram[S.R_QUAD] = 0xFF;
  };
  /** Single-step ray_render of `pose` into file 0 / 1 (interrupts off).  -> { total, setup, cast, draw, other, sub, steps (DDA steps, all rays) }.
   *  Keeps the caches as they are: call cold() first for a cold frame. */
  function measure(pose, file = 0) {
    R.wr16(m, S.RV_X, pose.x); R.wr16(m, S.RV_Y, pose.y); m.ram[S.RV_A] = pose.a & 255;
    m.ram[S.V_HIDDEN] = file; m.ram[S.V_HOFF] = file ? 0x20 : 0;
    const cpu = m.cpu, sp0 = cpu.sp, pc0 = cpu.pc;
    cpu.iff1 = false; cpu.halted = false; cpu.eiDelay = false;
    cpu.sp = (sp0 - 2) & 0xFFFF;
    m.bus.write(cpu.sp, SENTINEL & 0xFF); m.bus.write(cpu.sp + 1, SENTINEL >> 8);
    cpu.pc = S.ray_render;
    acc.fill(0);
    let steps = 0, n = 0;
    const t0 = m.tstates, xop = S.DDA_XOP, yop = S.DDA_YOP, bus = m.bus;
    let t = t0;
    while (cpu.pc !== SENTINEL) {
      const pc = cpu.pc, c = cls[pc];
      if (c === 255) throw new Error(`program counter $${pc.toString(16)} is outside every range of the split (pose ${JSON.stringify(pose)})`);
      if (pc === xop || pc === yop) steps++;
      R.Z.runZ80(cpu, bus, 1, m);
      acc[c] += m.tstates - t; t = m.tstates;
      if (++n > 400000) throw new Error('ray_render did not return');
    }
    if (cpu.sp !== sp0) throw new Error('ray_render broke SP');
    cpu.pc = pc0;
    const sub = {};
    SUBS.forEach((k, i) => { sub[k] = acc[i]; });
    const out = { total: m.tstates - t0, steps, sub };
    for (const [g, ks] of Object.entries(GROUPS)) out[g] = ks.reduce((s, k) => s + sub[k], 0);
    return out;
  }
  /** Fill the window of display file `file` with garbage, run `fn`, then compare the whole file with the reference.  -> [] or mismatch texts. */
  function checkPicture(pose, file, r, fn) {
    const base = file ? 0x6000 : 0x4000;
    for (let row = 0; row < 96; row++) for (let k = 0; k < 16; k++) m.ram[base + R.rowAddr(48 + row) + 8 + k] = r.int(0, 255);
    for (let i = 0; i < 64; i++) { m.ram[S.RAY_HHR + i] = r.int(0, 255); m.ram[S.RAY_PIR + i] = r.int(0, 255); m.ram[S.RAY_DISTL + i] = r.int(0, 255); m.ram[S.RAY_DISTH + i] = r.int(0, 255); }
    const before = R.dfileOf(m, file);
    const result = fn();
    const after = R.dfileOf(m, file), cast = R.castFrame(def.map, pose, colw);
    const exp = Uint8Array.from(before.bitmap);
    R.drawWalls(exp, cast);
    const bad = [], nb = R.diffCount(exp, after.bitmap), na = R.diffCount(before.attrs, after.attrs);
    if (nb) { const i = exp.findIndex((v, k) => v !== after.bitmap[k]); bad.push(`bitmap: ${nb} bytes differ, first at +${i}: machine ${after.bitmap[i]}, reference ${exp[i]}`); }
    if (na) bad.push(`attributes: ${na} bytes changed`);
    const got = R.rayArrays(m, S, 128 / colw);
    for (const [k, ref] of [['hh', cast.hh], ['pi', cast.pi], ['dist', cast.dist]]) {
      const j = got[k].findIndex((v, i) => v !== ref[i]);
      if (j >= 0) bad.push(`ray array ${k}: ray ${j} machine ${got[k][j]}, reference ${ref[j]}`);
    }
    return { bad, cast, result };
  }
  return { m, S, def, colw, N: 128 / colw, cold, measure, checkPicture };
}
