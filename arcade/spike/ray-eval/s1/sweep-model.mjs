"use strict";
// sweep-model.mjs -- S1 CONTRACT (a) 3, third check, and (a) 4: the JS model of the new cast against castFrame on seeded random frames.
//   node sweep-model.mjs [frames=1000000]      exit 1 on any difference or failed invariant
import { castFrame } from '../../../../src/tools/raycast-ref.js';
import { mapDef, rng, LISTS, R } from '../e0/lib.mjs';
import { castS1, castDoomRule, rayDiffs } from './model.mjs';

const total = +(process.argv[2] || 1000000);
const defs = LISTS.map(mapDef);
// extra: 4 seeded random 32 x 32 maps (not required by the contract; more geometry)
for (let i = 0; i < 4; i++) {
  const r = rng(0x51A0 + i), cells = R.randomCells(r, 32, 32, 0.12 + 0.05 * i), map = R.loadMap(R.rleEncode(cells), 32, 32), empty = [];
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (!map[y * 32 + x]) empty.push([x, y]);
  defs.push({ name: `rand${i}`, map, empty });
}
const r = rng(0x5151);
const st = {};
let frames = 0, rays = 0, bad = 0, doomPix = 0, doomDist = 0, doomRays = 0, doomFrames = 0;
const per = {};
const t0 = Date.now();
for (let f = 0; f < total; f++) {
  const def = defs[f % defs.length], colw = (f >> 3) & 1 ? 2 : 4;
  const [cx, cy] = def.empty[r.int(0, def.empty.length - 1)];
  const fr = () => (r.chance(0.1) ? 0 : r.chance(0.05) ? r.pick([1, 255, 128]) : r.int(0, 255));
  const a = r.chance(0.15) ? r.pick([0, 1, 2, 63, 64, 65, 127, 128, 129, 191, 192, 193, 254, 255, 8, 179]) : r.int(0, 255);
  const pose = { x: cx * 256 + fr(), y: cy * 256 + fr(), a };
  const ref = castFrame(def.map, pose, colw);
  let got;
  try { got = castS1(def.map, pose, colw, st); } catch (e) { bad++; if (bad < 10) console.log(`FAIL  ${def.name} colw ${colw} ${JSON.stringify(pose)}: ${e.message}`); continue; }
  const d = rayDiffs(ref, got);
  if (d.dist || d.pixels || got.steps !== ref.steps) { bad++; if (bad < 10) console.log(`FAIL  ${def.name} colw ${colw} ${JSON.stringify(pose)}: ${d.dist} distances, ${d.pixels} rays' pixels, steps ${got.steps} / ${ref.steps}`); }
  frames++; rays += ref.N;
  const dm = castDoomRule(def.map, pose, colw);
  if (dm) { const e = rayDiffs(ref, dm); doomPix += e.pixels; doomDist += e.dist; doomRays += ref.N; if (e.pixels) doomFrames++; const k = `${def.name}/${colw}`; (per[k] ??= [0, 0, 0]); per[k][0] += e.pixels; per[k][1] += ref.N; per[k][2] += e.pixels ? 1 : 0; }
}
console.log(`S1 model sweep: ${frames.toLocaleString('en-US')} frames, ${rays.toLocaleString('en-US')} rays (maps ${defs.map((d) => d.name).join(', ')}; colw 4 and 2), ${((Date.now() - t0) / 1000).toFixed(0)} s`);
console.log(`  model = castFrame on every ray (height, pattern, distance) and in DDA steps: ${bad ? `NO, ${bad} frames fail` : 'yes, 0 differences'}`);
console.log(`  invariants: largest |diff| ${st.maxAbsDiff}; largest sdx reached ${st.maxSdx}; smallest larger |component| ${st.minAbsV}; rays with a clamped axis ${st.clamped || 0}, the other axis' largest side distance on them ${st.maxOtherWhenClamped ?? '-'}`);
console.log(`  information (CONTRACT (a) 4): Doom's delta rule would change the pixels of ${doomPix.toLocaleString('en-US')} of ${doomRays.toLocaleString('en-US')} rays (${(100 * doomPix / doomRays).toFixed(2)} %), in ${(100 * doomFrames / frames).toFixed(1)} % of frames; distances of ${(100 * doomDist / doomRays).toFixed(2)} % of rays`);
for (const [k, [p, n, fr]] of Object.entries(per)) console.log(`    ${k}: ${(100 * p / n).toFixed(2)} % of rays`);
process.exit(bad ? 1 : 0);
