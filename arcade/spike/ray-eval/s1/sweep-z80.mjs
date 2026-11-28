"use strict";
// sweep-z80.mjs -- S1 CONTRACT (a) 3, second check, plus the table check (lesson 11 of the Doom note): on the S1 build,
//   * after boot, every byte of the cast's tables against the reference: the split reciprocal table (RAY_RECL / RAY_RECH, n = 128..383),
//     RECIP[0..127] (RAY_RECLO), RAY_HGT, RAY_COS, the map;
//   * per list and colw: `perList` seeded random legal poses and every angle 0..255 from 4 seeded positions, cold, the window and the ray
//     arrays pre-filled with garbage, compared with the reference (window bytes, ray arrays, attributes, DDA steps).
//   node sweep-z80.mjs [perList=1000] [--variant NAME]       exit 1 on any difference
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { buildVariant } from './variants.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const perList = +(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 1000), vname = arg('--variant', 's1');
const t = buildVariant(vname), S0 = t.syms;
const L = await import(pathToFileURL(join(t.out, 'arcade/spike/ray-eval/e0/lib.mjs')).href), R = L.R;
let failed = 0, frames = 0;
const fail = (s) => { failed++; if (failed < 30) console.log('FAIL  ' + s); };

function tableCheck(M) {
  const m = M.m, S = M.S;
  let bad = 0;
  const cmp = (what, addr, want) => { for (let i = 0; i < want.length; i++) if (m.ram[addr + i] !== want[i]) { bad++; if (bad < 5) console.log(`FAIL  table ${what} [${i}]: ${m.ram[addr + i]}, reference ${want[i]}`); } };
  if (S.S1_RECIP) {
    const lo = [], hi = [];
    for (let b = 0; b < 256; b++) { const n = b >= 128 ? b : b + 256; lo.push(R.RECIP[n] & 255); hi.push(R.RECIP[n] >> 8); }
    cmp('RECL', S.RAY_RECL, lo); cmp('RECH', S.RAY_RECH, hi);
    cmp('RECLO', S.RAY_RECLO, R.RECIP.slice(0, 128).flatMap((v) => [v & 255, v >> 8]));
  } else cmp('RECIP', S.RAY_RECIP, R.RECIP.flatMap((v) => [v & 255, v >> 8]));
  cmp('HGT', S.RAY_HGT, Array.from(R.HGT));
  cmp('COS', S.RAY_COS, Array.from(R.COS).flatMap((v) => [v & 255, (v >> 8) & 255]));
  cmp('map', S.MAP_RAM, Array.from(M.def.map));
  return bad;
}

for (const name of L.LISTS) for (const colw of [4, 2]) {
  const def = L.mapDef(name), M = L.machine(def, colw), g = L.rng(0x5100 + colw * 16 + name.length);
  const tb = tableCheck(M);
  if (tb) fail(`${name}/${colw}: ${tb} table bytes differ`);
  const poses = [];
  for (let i = 0; i < perList; i++) {
    const [cx, cy] = def.empty[g.int(0, def.empty.length - 1)];
    const fr = () => (g.chance(0.12) ? 0 : g.chance(0.05) ? g.pick([1, 255]) : g.int(0, 255));
    poses.push({ x: cx * 256 + fr(), y: cy * 256 + fr(), a: g.int(0, 255) });
  }
  for (let k = 0; k < 4; k++) { const [cx, cy] = def.empty[g.int(0, def.empty.length - 1)], x = cx * 256 + g.int(0, 255), y = cy * 256 + g.int(0, 255); for (let a = 0; a < 256; a++) poses.push({ x, y, a }); }
  poses.forEach((p, k) => {
    M.cold(p);
    const { bad, cast, result } = M.checkPicture(p, k & 1, g, () => M.measure(p, k & 1));
    if (bad.length) fail(`${name}/${colw} (${p.x}, ${p.y}, ${p.a}): ${bad.join(' | ')}`);
    if (result.steps !== cast.steps) fail(`${name}/${colw} (${p.x}, ${p.y}, ${p.a}): ${result.steps} DDA steps, reference ${cast.steps}`);
    frames++;
  });
  console.log(`${name}/${colw}: ${poses.length} frames, table check ${tb ? 'FAILED' : 'ok'}`);
}
console.log(failed ? `FAIL: ${failed} differences in ${frames} frames (variant ${vname})` : `PASS: ${frames} frames (variant ${vname}) equal the reference; every table byte equals the reference`);
process.exit(failed ? 1 : 0);
