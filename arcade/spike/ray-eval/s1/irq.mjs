"use strict";
// irq.mjs -- S1 CONTRACT (c): the real ISR (runtime's IM 1 handler at $0038, entered as the Z80 does: irqZ80 pushes PC, IFF1 = 0) injected
// at seeded random instruction boundaries inside ray_render, with the state varied per frame and per injection, not only the point:
//   * all registers random at entry (main, alternate, IX, IY), IFF1 on (as in play);
//   * per frame: the sound tick active (V_SFX_ACTIVE = an effect playing on channel A, so SND_TICK pushes BC, DE, HL and reads its records)
//     or not; V_SYNC busy / ready / request file 0 / 1 (the flip path of the ISR runs or not); R_T0 scratch random;
//   * per injection: the gap since the last one random (60 .. 3,000 T; 1 in 8 injections at the very next instruction after the ISR returns).
// Pass: the window, the four ray arrays and the attributes equal the reference; IX, IY, the alternate set and SP as at entry; the ISR always
// returns; the frame counter advanced by the number of injections.
//   node irq.mjs [frames=360] [--variant NAME]      exit 1 on a failure
//   node irq.mjs 60 --fault ix|iy|a|flags          self-test: the first interrupt in the DDA loop of each frame returns with that register
//                                                  changed (an ISR that does not save it); the run must FAIL
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { buildVariant } from './variants.mjs';
import { HERE } from './tree.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const nFrames = +(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 360), vname = arg('--variant', 's1');
const t = arg('--tree', '') ? { out: arg('--tree', '') } : buildVariant(vname);          // --tree DIR: an already built tree (mcheck.mjs)
const L = await import(pathToFileURL(join(t.out, 'arcade/spike/ray-eval/e0/lib.mjs')).href), R = L.R, Z = R.Z;
const E0 = JSON.parse(readFileSync(join(HERE, '../e0/poses.json'), 'utf8')).lists;
const KEEP = ['a2', 'f2', 'b2', 'c2', 'd2', 'e2', 'h2', 'l2', 'xh', 'xl', 'yh', 'yl', 'sp'];
const ALL = ['a', 'f', 'b', 'c', 'd', 'e', 'h', 'l', 'a2', 'f2', 'b2', 'c2', 'd2', 'e2', 'h2', 'l2', 'xh', 'xl', 'yh', 'yl'];
const SENT = 0xFFFE;
let failed = 0, frames = 0, injections = 0, inDda = 0, inLoopRam = 0, sndFrames = 0, flips = 0;
const fail = (s) => { failed++; if (failed < 20) console.log('FAIL  ' + s); };
const per = Math.ceil(nFrames / 6), FAULT = arg('--fault', '');

for (const name of L.LISTS) for (const colw of [4, 2]) {
  const def = L.mapDef(name), M = L.machine(def, colw), m = M.m, S = M.S, g = L.rng(0x1A0 + colw * 7 + name.length);
  const REC = 0xE800;                                    // effect records (type 1, channel A) in the game variable block ($E800-$E98F), unused by this game
  const poses = E0[name].poses;
  for (let f = 0; f < per; f++) {
    const p = g.chance(0.5) ? poses[g.int(0, poses.length - 1)] : (() => { const [cx, cy] = def.empty[g.int(0, def.empty.length - 1)]; return { x: cx * 256 + g.int(0, 255), y: cy * 256 + g.int(0, 255), a: g.int(0, 255) }; })();
    const file = f & 1;
    M.cold(p);
    for (let i = 0; i < 24; i++) m.ram[S.R_T0 + i] = g.int(0, 255);
    const snd = g.chance(0.5);
    for (let k = 0; k < 100; k++) { m.ram[REC + 4 * k] = (60 + 3 * k) & 255; m.ram[REC + 4 * k + 1] = ((((60 + 3 * k) >> 8) & 15) | (g.int(1, 15) << 4)); m.ram[REC + 4 * k + 2] = g.int(0, 31); m.ram[REC + 4 * k + 3] = 0; }
    m.ram[S.V_SFX_ACTIVE] = snd ? 1 : 0; m.ram[S.V_SFX_CH] = 1; R.wr16(m, S.V_SFX_PTR, REC);
    if (snd) sndFrames++;
    m.ram[S.V_SYNC] = g.pick([0, 1, 2, 3]);
    const frames0 = R.rd16(m, S.V_FRAMES);
    let nInj = 0, faulted = false;
    const res = M.checkPicture(p, file, g, () => {
      R.wr16(m, S.RV_X, p.x); R.wr16(m, S.RV_Y, p.y); m.ram[S.RV_A] = p.a & 255;
      m.ram[S.V_HIDDEN] = file; m.ram[S.V_HOFF] = file ? 0x20 : 0;
      const cpu = m.cpu, sp0 = cpu.sp, pc0 = cpu.pc;
      for (const k of ALL) cpu[k] = g.int(0, 255);
      cpu.iff1 = true; cpu.iff2 = true; cpu.halted = false; cpu.eiDelay = false;
      cpu.sp = (sp0 - 2) & 0xFFFF; m.bus.write(cpu.sp, SENT & 0xFF); m.bus.write(cpu.sp + 1, SENT >> 8);
      cpu.pc = S.ray_render;
      const keep = Object.fromEntries(KEEP.map((k) => [k, cpu[k]]));
      let next = m.tstates + g.int(60, 3000), n = 0;
      while (cpu.pc !== SENT) {
        if (m.tstates >= next && cpu.iff1 && !cpu.eiDelay && !cpu.halted) {
          const pc = cpu.pc, sp = cpu.sp;
          if (pc >= S.DDA && pc < S.RAY_RAM_END) inDda++;
          if (pc >= S.CHAIN && pc < S.RAY_MUL_END) inLoopRam++;
          Z.irqZ80(cpu, m.bus); nInj++; injections++;
          let s = 0;
          while (!(cpu.pc === pc && cpu.sp === sp) && s < 2000) { Z.runZ80(cpu, m.bus, 1, m); s++; }
          if (s >= 2000) { fail(`${name}/${colw}: the ISR did not return (pc ${pc.toString(16)})`); break; }
          if (FAULT && pc >= S.DDA && pc < S.RAY_RAM_END && !faulted) {       // --fault: an ISR that does not keep this register (self-test)
            faulted = true;
            if (FAULT === 'ix') cpu.xl ^= 1; else if (FAULT === 'iy') cpu.yl ^= 4; else if (FAULT === 'a') cpu.a ^= 1; else if (FAULT === 'flags') cpu.f ^= 0x01;
          }
          next = g.chance(1 / 8) ? m.tstates : m.tstates + g.int(60, 3000);
        }
        Z.runZ80(cpu, m.bus, 1, m);
        if (++n > 2000000) { fail('ray_render did not return'); break; }
      }
      for (const k of KEEP.filter((k) => k !== 'sp')) if (cpu[k] !== keep[k]) fail(`${name}/${colw} (${p.x}, ${p.y}, ${p.a}): ${k} ${keep[k]} -> ${cpu[k]}`);
      if (cpu.sp !== sp0) fail(`${name}/${colw}: SP ${sp0} -> ${cpu.sp}`);
      cpu.pc = pc0; cpu.iff1 = false; cpu.iff2 = false;
      return nInj;
    });
    if (res.bad.length) fail(`${name}/${colw} (${p.x}, ${p.y}, ${p.a}) snd ${snd}: ${res.bad.join(' | ')}`);
    if (((R.rd16(m, S.V_FRAMES) - frames0) & 0xFFFF) !== nInj) fail(`${name}/${colw}: V_FRAMES advanced ${R.rd16(m, S.V_FRAMES) - frames0}, ${nInj} interrupts`);
    frames++;
  }
}
console.log(`S1 interrupt injection (variant ${vname}): ${frames} frames, ${injections} interrupts (${inDda} inside the DDA loop, ${inLoopRam} in RAY_RAM code), sound tick active in ${sndFrames} frames`);
console.log(failed ? `FAIL: ${failed} failures` : 'PASS: pictures and ray arrays exact; IX, IY, the alternate set and SP kept; every ISR returned; V_FRAMES counted every interrupt');
process.exit(failed ? 1 : 0);
