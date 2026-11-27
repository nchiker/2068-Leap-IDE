"use strict";
// vaults-run.mjs -- run the compiled Vaults on the real v4 runtime (TSRun) with a recorded stick script (the loop of
// tests/arcade-m8-vaults-perf.mjs: the stick is set at the game's frame entry).  Used by record-walk.mjs and verify-v4.mjs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sha } from './lib.mjs';
import { compile } from '../../../../src/lang/arcade/arcade-compile.js';
import { VAULTS_SRC, VAULTS_ASSETS } from '../../../../tests/arcade-m8-vaults-harness.mjs';
import { bootedMachine, M } from '../../../tests/fast-boot.mjs';

const Z = await import('../../../../tsrun/z80.js');
export const FRAME_T = M.tStatesPerFrame;
const contact = (v) => (~((v & 15) | (v & 16 ? 0x80 : 0))) & 0xFF;

export function compileVaults() {
  const dir = join(ROOT, 'arcade/build/v4');
  const rt = JSON.parse(readFileSync(join(dir, 'runtime.json'), 'utf8'));
  const img = new Uint8Array(readFileSync(join(dir, rt.image ?? 'runtime.bin')));
  const res = compile(VAULTS_SRC, { runtime: rt, image: img, assets: VAULTS_ASSETS });
  if (res.errors.length) throw new Error('compile: ' + res.errors.map((e) => `${e.line}:${e.col} ${e.message}`).join(' | '));
  return { res, S: { ...rt.symbols, ...(rt.constants ?? {}) }, runtimeSha: sha(img) };
}

/**
 * Play `runs` ([value, ticks]).  Returns { frames: [{ tick, x, y, a, map }] at every entry of ray_render, attrs: { top, bottom } read from the
 * shown display file, m, S }.  stopAfter: stop at the frame loop's wait after that many rendered frames (a machine ready for direct calls).
 */
export function record(runs, { stopAfter = 0 } = {}) {
  const stick = []; for (const [v, n] of runs) for (let i = 0; i < n; i++) stick.push(v);
  const { res, S, runtimeSha } = compileVaults();
  const m = bootedMachine(res.dck);
  const rd16 = (a) => m.ram[a] | (m.ram[a + 1] << 8);
  for (let f = 0; f < 400 && rd16(S.HO_MARK) !== S.HO_MARK_VALUE; f++) M.runFrame(m);
  if (rd16(S.HO_MARK) !== S.HO_MARK_VALUE) throw new Error('the runtime did not boot');
  const fe = res.map.entries.frame, frames = [];
  let entries = 0, attrs = null, stopped = false;
  const total = stick.length;
  for (let f = 0; f < total * 8 + 200 && !stopped; f++) {
    const end = m.frameStart + FRAME_T;
    while (m.tstates < end) {
      const cpu = m.cpu, pc = cpu.pc;
      if (pc === fe) { entries++; m.joystick[0] = contact(stick[entries - 1] ?? 0); m.joystick[1] = contact(0); }
      if (pc === S.ray_render) {
        frames.push({ tick: entries, x: rd16(S.RV_X), y: rd16(S.RV_Y), a: m.ram[S.RV_A], map: m.ram.slice(S.MAP_RAM, S.MAP_RAM + 1024) });
        if (frames.length === 40) {                                  // the view has been on for a while: read the window's attributes (screen 0 and 1 alike)
          const at = (base, cy) => m.ram[base + 0x1800 + cy * 32 + 8];
          const top = at(0x4000, 6), bottom = at(0x4000, 12);
          for (const base of [0x4000, 0x6000]) for (let cy = 0; cy < 12; cy++) for (let cx = 0; cx < 16; cx++) {
            if (m.ram[base + 0x1800 + (6 + cy) * 32 + 8 + cx] !== (cy < 6 ? top : bottom)) throw new Error(`window attributes are not two bands (file at ${base.toString(16)})`);
          }
          attrs = { top, bottom };
        }
      }
      if (stopAfter && frames.length >= stopAfter && pc === S.TICK_LOOP && !cpu.halted) { stopped = true; break; }
      if (cpu.halted) break;
      Z.runZ80(cpu, m.bus, 1, m);
    }
    if (!stopped) M.runFrame(m);
    if (entries >= total) break;
  }
  if (stopAfter && !stopped) throw new Error('the frame loop was not reached');
  return { frames, attrs, runtimeSha, m, S };
}
