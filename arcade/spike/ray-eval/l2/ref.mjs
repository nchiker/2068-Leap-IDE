"use strict";
// ref.mjs -- L2's JavaScript reference (CONTRACT section 1), written before the Z80 patches.  The v4 picture of src/tools/raycast-ref.js plus
// the seam columns.  Pure: imports only the production reference.
import { castFrame, frameSetup, castPos, axisRef, drawWalls, rowAddr, VIEW, PAT, s16, u16 } from '../../../../src/tools/raycast-ref.js';

/** variant 'A' (cell, face) or 'B' (cell, face, half).  -> { cast, rays: [{ cell, side, q, id }], seam: [bool] } */
export function castSeams(map, pose0, colw, variant) {
  if (variant !== 'A' && variant !== 'B') throw new Error('variant A or B');
  const cast = castFrame(map, pose0, colw), pose = castPos(pose0), N = 128 / colw, s = frameSetup(pose, N);
  const fx = pose.x & 255, fy = pose.y & 255, p0 = (pose.y >> 8) * 32 + (pose.x >> 8), rays = [], seam = [];
  let rdx = s.rdx, rdy = s.rdy;
  for (let j = 0; j < N; j++) {
    const ax = axisRef(rdx, fx), ay = axisRef(rdy, fy);
    let sdx = ax.sd, sdy = ay.sd, ptr = p0, side = 0;
    for (;;) {
      if (sdx < sdy) { sdx = u16(sdx + ax.step); ptr += ax.neg ? -1 : 1; side = 0; } else { sdy = u16(sdy + ay.step); ptr += ay.neg ? -32 : 32; side = 1; }
      if (map[ptr]) break;
    }
    const perp = side === 0 ? u16(sdx - ax.step) : u16(sdy - ay.step);
    if (perp !== cast.dist[j]) throw new Error(`castSeams: ray ${j} differs from castFrame`);
    const sdO = side === 0 ? sdy : sdx, O = side === 0 ? ay : ax;
    const n = u16(sdO - perp), q = (n > (O.step >> 1) ? 1 : 0) ^ (O.neg ? 1 : 0);
    const id = ptr * 4 + side * 2 + (variant === 'B' ? q : 0);
    seam.push(j > 0 && id !== rays[j - 1].id);
    rays.push({ cell: ptr, side, q, id });
    rdx = s16(rdx + s.stx); rdy = s16(rdy + s.sty);
  }
  return { cast, rays, seam };
}
/** Draw the walls with seams into a 6,144-byte display file.  -> castSeams' result. */
export function drawSeamWalls(bitmap, map, pose, colw, variant, pat = PAT) {
  const r = castSeams(map, pose, colw, variant);
  drawWalls(bitmap, r.cast, pat);
  r.seam.forEach((on, j) => {
    if (!on) return;
    const x = j * colw;
    for (let row = 0; row < VIEW.H; row++) {
      const d = row >= 48 ? row - 48 : 47 - row;
      if (d < r.cast.hh[j]) bitmap[rowAddr(VIEW.Y0 + row) + VIEW.X0 + (x >> 3)] &= ~(0x80 >> (x & 7));
    }
  });
  return r;
}
