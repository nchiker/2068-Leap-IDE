"use strict";
// S4 shared code: run compiled Vaults on the real runtime v4 and measure, per tick, the whole tick, PROC FRAME (interrupt time excluded),
// its exclusive split by PROC (a shadow stack on the PROC entry addresses) and the game's state; the FIGHT patch; the stick scripts.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, '../../../..');
const { compile } = await import(join(ROOT, 'src/lang/arcade/arcade-compile.js'));
const { VAULTS_SRC, VAULTS_ASSETS } = await import(join(ROOT, 'tests/arcade-m8-vaults-harness.mjs'));
const { loadRuntime, runsToStick, BUDGET, profile } = await import(join(ROOT, 'tests/arcade-m8-vaults-perf.mjs'));
const { WIN_RUNS, LOSE_RUNS } = await import(join(ROOT, 'tests/arcade-m8-vaults-script.mjs'));
const { bootedMachine } = await import(join(ROOT, 'arcade/tests/fast-boot.mjs'));
const M = await import(join(ROOT, 'tsrun/machine.js'));
const Z = await import(join(ROOT, 'tsrun/z80.js'));
const { CELLS } = await import(join(ROOT, 'arcade/examples/vaults.assets.gen.mjs'));
export { compile, VAULTS_SRC, VAULTS_ASSETS, BUDGET, profile, bootedMachine, M, Z, CELLS };
export const FRAME_T = M.tStatesPerFrame;
export const RT = loadRuntime();
export const SYM = { ...RT.rt.symbols, ...RT.rt.constants };
export const fmt = (v) => Math.round(v).toLocaleString('en-US');
export const maxOf = (a) => a.reduce((s, v) => Math.max(s, v), -Infinity);
export const avg = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const s16 = (v) => ((v & 0xFFFF) ^ 0x8000) - 0x8000;

export function build(src) {
  const res = compile(src, { runtime: RT.rt, image: RT.img, assets: VAULTS_ASSETS });
  if (res.errors.length) throw new Error('compile: ' + res.errors.map((e) => `${e.line}:${e.col} ${e.message}`).join(' | '));
  return res;
}

// ---- text patches -----------------------------------------------------------------------------------------------------------------
export function patch(src, old, neu) {
  const n = src.split(old).length - 1;
  if (n !== 1) throw new Error(`patch: the old text occurs ${n} times:\n${old}`);
  return src.replace(old, () => neu);
}

// ---- the forced fight --------------------------------------------------------------------------------------------------------------
const empty = (x, y) => x >= 0 && y >= 0 && x < 32 && y < 32 && CELLS[y * 32 + x] === 0;
/** Cells reachable from (x, y) with their walking distance. */
function reach(x, y) {
  const d = new Map([[y * 32 + x, 0]]), q = [[x, y]];
  while (q.length) {
    const [cx, cy] = q.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (empty(nx, ny) && !d.has(ny * 32 + nx)) { d.set(ny * 32 + nx, d.get(cy * 32 + cx) + 1); q.push([nx, ny]); }
    }
  }
  return d;
}
/** Arenas: the most open parts of the maze (most empty cells in the 7 x 7 around), at least 8 cells apart; posts: five empty cells 1 to 3 steps away, seeded. */
export function arenas(count = 4, layouts = 2) {
  const open = [];
  for (let y = 1; y < 31; y++) for (let x = 1; x < 31; x++) if (empty(x, y)) {
    let n = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) n += empty(x + dx, y + dy) ? 1 : 0;
    open.push({ x, y, n });
  }
  open.sort((a, b) => b.n - a.n || a.y - b.y || a.x - b.x);
  const picked = [];
  for (const c of open) if (picked.every((p) => Math.abs(p.x - c.x) + Math.abs(p.y - c.y) >= 8)) { picked.push(c); if (picked.length === count) break; }
  let seed = 0x54;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
  const out = [];
  picked.forEach((c, k) => {
    for (let l = 0; l < layouts; l++) {
      const cells = [...reach(c.x, c.y)].filter(([, d]) => (l === 0 ? d >= 1 && d <= 2 : d >= 2 && d <= 4)).map(([i]) => i);
      const posts = [];
      while (posts.length < 5) { const i = cells.splice(rnd(cells.length), 1)[0]; posts.push([(i % 32) * 256 + 128, Math.floor(i / 32) * 256 + 128]); }
      out.push({ name: `a${k}${l ? 'far' : 'near'}`, x: c.x * 256 + 128, y: c.y * 256 + 128, angle: [0, 64, 128, 192][k % 4], posts });
    }
  });
  return out;
}
/** The FIGHT patch (CONTRACT.md section 2).  `awake`: how many of the five start awake (5, or the variant's cap). */
export function fight(src, A, awake = 5) {
  const lines = A.posts.map(([x, y], i) => `    ex(${i}) = ${x} : ey(${i}) = ${y}${i < awake ? ` : ea(${i}) = 1` : ''}`).join('\n');
  let s = patch(src, '    px = SX0 : py = SY0\n', `    px = ${A.x} : py = ${A.y} : pa = ${A.angle}\n${lines}\n`);
  if (s.includes('  DIM nch\n')) s = patch(s, '    nch = 0\n', `    nch = ${awake}\n`);
  return patch(s, '  PROC PLAYTICK():\n', '  PROC PLAYTICK():\n    hp = 100 : eh(0) = 3 : eh(1) = 3 : eh(2) = 3 : eh(3) = 3 : eh(4) = 3\n');
}
export const FIGHT_TICKS = 220;                    // 17 title ticks, then the fight
const UP = 1, DOWN = 2, LEFT = 4, RIGHT = 8, FIRE = 16;
export const SCRIPTS = {
  stand: (t) => (t < 17 ? 0 : FIRE),
  turn: (t) => (t < 17 ? 0 : t === 17 ? FIRE : FIRE | RIGHT),
  walk: (t) => (t < 17 ? 0 : t === 17 ? FIRE : FIRE | ((t >> 4) & 1 ? DOWN : UP) | ((t >> 3) % 3 === 0 ? LEFT : (t >> 3) % 3 === 1 ? RIGHT : 0)),
};
export const RUN_SCRIPTS = [['win', WIN_RUNS], ['lose', LOSE_RUNS]].map(([name, rr]) => ({ name, ticks: rr.reduce((s, [, k]) => s + k, 0), stick: runsToStick(rr) }));

// ---- a measured run --------------------------------------------------------------------------------------------------------------
const contact = (v) => (~((v & 15) | (v & 16 ? 0x80 : 0))) & 0xFF;
/** Run `ticks` ticks of `res`.  -> one record per tick: { n, t, render, frame: { tx, procs: {NAME: T}, rts: {RT: T}, calls: {NAME: n} }, at the tick's end: scene, st, hp, kills, px, py, ex, ey, eh, ea } */
export function run(res, { ticks, stick }) {
  const S = SYM, m = bootedMachine(res.dck);
  const rd16 = (a) => m.ram[a] | (m.ram[a + 1] << 8);
  for (let f = 0; f < 400 && rd16(S.HO_MARK) !== S.HO_MARK_VALUE; f++) M.runFrame(m);
  const procAt = new Map(Object.entries(res.map.procs).map(([k, a]) => [a, k]));
  const rtAt = new Map(Object.entries(RT.rt.symbols).filter(([k]) => /^RT_[A-Z0-9_]+$/.test(k) && !['RT_ARGS', 'RT_BASE', 'RT_END', 'RT_ENTRY', 'RT_SEED', 'RT_SEED_INIT', 'RT_VIDEO'].includes(k)).map(([k, a]) => [a, k]));
  const fe = res.map.entries.frame, V = res.map.vars, AR = res.map.arrays, sceneAt = res.gen.symbols.scene.cur;
  const arr = (k) => Array.from({ length: 5 }, (_, i) => s16(rd16(AR[k].addr + 2 * i)));
  const out = [];
  let inIsr = false, isrT0 = 0, isrAcc = 0, w0 = null, fr = null, r0 = null, entries = 0, last = null;
  for (let f = 0; f < ticks * 8 + 100 && out.length < ticks; f++) {
    const end = m.frameStart + FRAME_T;
    while (m.tstates < end) {
      const cpu = m.cpu, pc = cpu.pc;
      const isr = (pc >= S.ISR && pc < S.ISR_END) || (pc >= S.SND_S && pc < S.SND_E) || (inIsr && pc >= S.SND_XS && pc < S.SND_E);
      if (isr && !inIsr) { inIsr = true; isrT0 = m.tstates - 13; } else if (!isr && inIsr) { inIsr = false; isrAcc += m.tstates - isrT0; }
      if (!inIsr) {
        if (pc === S.WORK_START) { w0 = { t0: m.tstates, render: 0 }; last = null; }
        if (pc === fe && w0) {
          entries++;
          const v = stick(entries);
          m.joystick[0] = contact(v); m.joystick[1] = contact(0);
          fr = { t0: m.tstates, i0: isrAcc, stack: [], procs: {}, rts: {}, calls: {}, rt: null, sceneIn: m.ram[sceneAt], stIn: rd16(V.ST) };
        }
        if (fr && pc === S.AFTER_FRAME) { fr.tx = m.tstates - fr.t0 - (isrAcc - fr.i0); last = fr; fr = null; }
        if (fr) {
          // returns first (a tail call leaves two entries with one return address: both are popped), then an entry
          let top;
          while ((top = fr.stack[fr.stack.length - 1]) && pc === top.ret && cpu.sp === top.sp + 2) { fr.stack.pop(); fr.rt = null; }
          const name = procAt.get(pc);
          if (name !== undefined) {
            top = fr.stack[fr.stack.length - 1];
            if (!(top && top.name === name && top.sp === cpu.sp)) { fr.stack.push({ name, sp: cpu.sp, ret: rd16(cpu.sp) }); fr.calls[name] = (fr.calls[name] ?? 0) + 1; }
          }
          if (rtAt.has(pc)) fr.rt = rtAt.get(pc); else if (pc >= 0x8000 && pc < 0xC000) fr.rt = null;
        }
        if (w0) {
          if (pc === S.ray_render && !r0) r0 = { t0: m.tstates, i0: isrAcc, sp: cpu.sp, ret: rd16(cpu.sp) };
          else if (r0 && pc === r0.ret && cpu.sp === r0.sp + 2) { w0.render += m.tstates - r0.t0 - (isrAcc - r0.i0); r0 = null; }
        }
        if (pc === S.WORK_END && w0) {
          out.push({ n: entries, t: m.tstates - w0.t0, render: w0.render, frame: last, sceneIn: last?.sceneIn, stIn: last?.stIn, scene: m.ram[sceneAt], st: rd16(V.ST),
            hp: s16(rd16(V.HP)), kills: rd16(V.KILLS), score: rd16(V.SCORE), px: s16(rd16(V.PX)), py: s16(rd16(V.PY)), ex: arr('EX'), ey: arr('EY'), eh: arr('EH'), ea: arr('EA') });
          w0 = null;
        }
      }
      if (cpu.halted) break;
      const t0 = m.tstates;
      Z.runZ80(cpu, m.bus, 1, m);
      if (fr && !inIsr) {
        const dt = m.tstates - t0, key = fr.stack.length ? fr.stack[fr.stack.length - 1].name : '(entry stub)';
        fr.procs[key] = (fr.procs[key] ?? 0) + dt;
        const rk = fr.rt ?? '(game code)';
        fr.rts[rk] = (fr.rts[rk] ?? 0) + dt;
      }
    }
    M.runFrame(m);
  }
  if (out.length < ticks) throw new Error(`only ${out.length} of ${ticks} ticks ran`);
  return out;
}
export const SCENE_PLAY = 2;
/** A play tick: the game is being played when PROC FRAME starts (scene play, st = 1) and the scene is still play at the end. */
export const isPlay = (x) => x.sceneIn === SCENE_PLAY && x.scene === SCENE_PLAY && x.stIn === 1;
/** A play-scene tick that is not one of the first two of its scene (the runtime paints a new scene into both display files). */
export const steady = (ticks) => ticks.filter((x, k) => k >= 3 && [x, ticks[k - 1], ticks[k - 2]].every((u) => u.scene === SCENE_PLAY));
