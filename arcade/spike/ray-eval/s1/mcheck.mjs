"use strict";
// mcheck.mjs -- S1: run the checks on ONE mutant (or the seeded fault, or the unchanged build) in this process's own tree.
//   node mcheck.mjs INDEX | seeded | none        prints one JSON line: { name, status: caught | missed | refused, by, detail }
// Checks, in order, stopping at the first that fails: (1) the table check; (2) the E0 set, all 2,400 renders, cold (window, ray arrays,
// attributes, DDA steps; a crash or a run past 400,000 instructions counts); (3) a Z80 sweep of 200 seeded random poses per list and colw
// plus every angle from one position; (4) 30 frames of the interrupt injection (irq.mjs's method).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { buildVariant } from './variants.mjs';
import { HERE } from './tree.mjs';
import { MUTANTS, SEEDED } from './mutants.mjs';

const which = process.argv[2];
const [name, edits] = which === 'seeded' ? SEEDED : which === 'none' ? ['none (the unchanged S1 build)', []] : MUTANTS[+which];
const out = (o) => { console.log(JSON.stringify({ name, ...o })); process.exit(0); };
let t;
try { t = buildVariant('s1', { edits }, `mut${which}`); }
catch (e) { out({ status: 'refused', by: 'build', detail: String(e.message).split('\n').slice(0, 3).join(' ') }); }

const L = await import(pathToFileURL(join(t.out, 'arcade/spike/ray-eval/e0/lib.mjs')).href), R = L.R;
const E0 = JSON.parse(readFileSync(join(HERE, '../e0/poses.json'), 'utf8')).lists;
function tableBad(M) {
  const m = M.m, S = M.S;
  let bad = 0;
  const cmp = (addr, want) => { for (let i = 0; i < want.length; i++) if (m.ram[addr + i] !== want[i]) bad++; };
  const lo = [], hi = [];
  for (let b = 0; b < 256; b++) { const n = b >= 128 ? b : b + 256; lo.push(R.RECIP[n] & 255); hi.push(R.RECIP[n] >> 8); }
  cmp(S.RAY_RECL, lo); cmp(S.RAY_RECH, hi); cmp(S.RAY_RECLO, R.RECIP.slice(0, 128).flatMap((v) => [v & 255, v >> 8]));
  cmp(S.RAY_HGT, Array.from(R.HGT)); cmp(S.RAY_COS, Array.from(R.COS).flatMap((v) => [v & 255, (v >> 8) & 255])); cmp(S.MAP_RAM, Array.from(M.def.map));
  return bad;
}
function frame(M, p, k, g) {
  try {
    M.cold(p);
    const { bad, cast, result } = M.checkPicture(p, k & 1, g, () => M.measure(p, k & 1));
    if (bad.length) return bad[0];
    if (result.steps !== cast.steps) return `steps ${result.steps} / ${cast.steps}`;
    return null;
  } catch (e) { return `crash: ${e.message.slice(0, 80)}`; }
}
const machines = {};
const mach = (name, colw) => (machines[`${name}/${colw}`] ??= L.machine(L.mapDef(name), colw));
for (const name of L.LISTS) for (const colw of [4, 2]) { let M; try { M = mach(name, colw); } catch (e) { out({ status: 'caught', by: 'boot', detail: e.message.slice(0, 100) }); } const b = tableBad(M); if (b) out({ status: 'caught', by: 'table check', detail: `${name}/${colw}: ${b} bytes` }); }
for (const name of L.LISTS) for (const colw of [4, 2]) {
  const M = mach(name, colw), g = L.rng(0xE200 + colw);
  for (const [k, p] of E0[name].poses.entries()) { const e = frame(M, p, k, g); if (e) out({ status: 'caught', by: 'E0 set', detail: `${name}/${colw} pose ${k}: ${e}` }); }
}
for (const name of L.LISTS) for (const colw of [4, 2]) {
  const M = mach(name, colw), def = M.def, g = L.rng(0x3300 + colw + name.length);
  const poses = [];
  for (let i = 0; i < 200; i++) { const [cx, cy] = def.empty[g.int(0, def.empty.length - 1)]; poses.push({ x: cx * 256 + (g.chance(0.12) ? 0 : g.int(0, 255)), y: cy * 256 + (g.chance(0.12) ? 0 : g.int(0, 255)), a: g.int(0, 255) }); }
  const [cx, cy] = def.empty[g.int(0, def.empty.length - 1)];
  for (let a = 0; a < 256; a++) poses.push({ x: cx * 256 + 77, y: cy * 256 + 201, a });
  for (const [k, p] of poses.entries()) { const e = frame(M, p, k, g); if (e) out({ status: 'caught', by: 'Z80 sweep', detail: `${name}/${colw} (${p.x}, ${p.y}, ${p.a}): ${e}` }); }
}
try { execFileSync('node', [join(HERE, 'irq.mjs'), '30', '--tree', t.out], { stdio: 'pipe' }); }
catch (e) { out({ status: 'caught', by: 'interrupt injection', detail: String(e.stdout).split('\n').find((l) => l.startsWith('FAIL')) || 'exit 1' }); }
out({ status: 'missed', by: null, detail: 'no check failed' });
