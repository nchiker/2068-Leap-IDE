"use strict";
// E0: the hand-picked edge poses, derived from each map by rules (so that the same rules serve all three maps).
import { R, isLegal, keyOf } from './lib.mjs';

/** The longest straight run of empty cells in direction (dx, dy): { x, y (start cell), len }, the first in scan order. */
function longestRun(def, dx, dy) {
  const wall = (x, y) => x < 0 || y < 0 || x >= 32 || y >= 32 || def.map[y * 32 + x] !== 0;
  let best = { len: 0 };
  for (const [x, y] of def.empty) { let n = 0; while (!wall(x + n * dx, y + n * dy)) n++; if (n > best.len) best = { x, y, len: n }; }
  return best;
}
/** Angles whose fan of N rays has a ray with a component of exactly 0. */
export function zeroAngles(N) {
  const out = [];
  for (let a = 0; a < 256; a++) {
    const s = R.frameSetup({ a }, N);
    let rdx = s.rdx, rdy = s.rdy;
    for (let j = 0; j < N; j++) { if (!rdx || !rdy) { out.push(a); break; } rdx = R.s16(rdx + s.stx); rdy = R.s16(rdy + s.sty); }
  }
  return out;
}
export function handPoses(def) {
  const out = [], seen = new Set();
  const add = (x, y, a, note) => {
    const p = { x, y, a: a & 255, tag: 'hand', note };
    if (!isLegal(def, p)) throw new Error(`hand pose ${note} (${x}, ${y}, ${a}) is not legal`);
    if (!seen.has(keyOf(p))) { seen.add(keyOf(p)); out.push(p); }
  };
  const wall = (x, y) => def.map[y * 32 + x] !== 0;
  // 1. corners: for each of the four corner orientations, the corner cell nearest that map corner; 1/256 from both walls, facing in and out
  for (const [sx, sy, face] of [[-1, -1, 160], [1, -1, 224], [-1, 1, 96], [1, 1, 32]]) {
    const cx = sx < 0 ? 0 : def.w - 1, cy = sy < 0 ? 0 : def.h - 1;
    const c = def.empty.filter(([x, y]) => wall(x + sx, y) && wall(x, y + sy)).sort((u, v) => Math.abs(u[0] - cx) + Math.abs(u[1] - cy) - Math.abs(v[0] - cx) - Math.abs(v[1] - cy))[0];
    const x = c[0] * 256 + (sx < 0 ? 1 : 255), y = c[1] * 256 + (sy < 0 ? 1 : 255);
    add(x, y, face, 'corner 1/256 from two walls, facing it');
    add(x, y, face + 128, 'corner 1/256 from two walls, looking out');
  }
  // 2. the longest straight views, along the axis and 1 off it; in the middle of the cell and 1/256 from each side of it
  for (const [dx, dy, a] of [[1, 0, 0], [0, 1, 64], [-1, 0, 128], [0, -1, 192]]) {
    const run = longestRun(def, dx, dy), x = run.x * 256, y = run.y * 256;
    for (const d of [0, 1, -1]) add(x + 128, y + 128, a + d, `longest run (${run.len} cells), angle ${a}${d ? (d > 0 ? ' + 1' : ' - 1') : ''}`);
    for (const f of [1, 255]) for (const d of [0, 2, -2]) add(x + (dx ? 128 : f), y + (dx ? f : 128), a + d, `longest run, 1/256 from a side, angle ${(a + d) & 255}`);
  }
  // 3. exact cell edges (fraction 0) and the cheapest / dearest multiplier bytes, at cells spread over the map
  const spread = [0.1, 0.35, 0.6, 0.85].map((k) => def.empty[Math.floor(k * def.empty.length)]);
  const [c0, c1, c2, c3] = spread.map(([x, y]) => [x * 256, y * 256]);
  for (const a of [0, 64, 128, 192, 40]) add(c0[0], c0[1], a, 'both fractions 0');
  for (const a of [0, 100, 216]) add(c1[0], c1[1] + 128, a, 'x fraction 0');
  for (const a of [64, 156, 24]) add(c1[0] + 128, c1[1], a, 'y fraction 0');
  for (const [fx, fy] of [[1, 1], [255, 255], [85, 85], [171, 171], [128, 128]]) add(c2[0] + fx, c2[1] + fy, 20, `fractions ${fx}, ${fy}`);
  // 4. angles with an exactly zero ray component at 32 or 64 rays
  for (const N of [32, 64]) for (const a of zeroAngles(N)) add(c3[0] + 1, c3[1] + 255, a, `a ray component exactly 0 (${N} rays)`);
  // 5. axis-aligned and diagonal angles from one open cell
  for (const a of [0, 1, 255, 63, 64, 65, 127, 128, 129, 191, 192, 193, 32, 96, 160, 224]) add(c2[0] + 128, c2[1] + 128, a, 'axis / diagonal angle');
  return out;
}
