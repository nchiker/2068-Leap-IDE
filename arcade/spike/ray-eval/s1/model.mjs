"use strict";
// model.mjs -- S1: a JS model of the new cast, integer for integer as s1/ray.asm computes it (CONTRACT.md section 2 (a)).
// The reference it must equal is castFrame of src/tools/raycast-ref.js.  Also: the "Doom rule" cast for the information figure of (a) 4.
import { axisRef, frameSetup, castPos, HGT, RECIP, s16, u16 } from '../../../../src/tools/raycast-ref.js';

/** The clamp of a first side distance (ray.asm: LD H,$7F when bit 15 is set; v = 0 gives $7FFF). */
export const clampSd = (sd) => (sd > 32767 ? 0x7F00 | (sd & 255) : sd);

/** The new cast.  -> { hh, pi, dist, steps, maxSteps, stats } ; throws when an invariant of the exactness argument fails. */
export function castS1(map, pose0, colw, stats = null) {
  const pose = castPos(pose0), N = 128 / colw, s = frameSetup(pose, N);
  const fx = pose.x & 255, fy = pose.y & 255, p0 = (pose.y >> 8) * 32 + (pose.x >> 8);
  const hh = new Uint8Array(N), pi = new Uint8Array(N), dist = new Uint16Array(N);
  let rdx = s.rdx, rdy = s.rdy, steps = 0, maxSteps = 0;
  for (let j = 0; j < N; j++) {
    const ax = axisRef(rdx, fx), ay = axisRef(rdy, fy);
    const sdx = clampSd(ax.sd), sdy = clampSd(ay.sd), dx = ax.step, dy = ay.step;
    if (dx > 32767 || dy > 32767 || dx < 1 || dy < 1) throw new Error('step out of range');
    let diff = sdx - sdy, iy = sdx, ptr = p0, n = 0, side, cell;
    const cx = sdx !== ax.sd, cy = sdy !== ay.sd;                    // clamped axes
    for (;;) {
      if (diff < -32768 || diff > 32767) throw new Error(`diff ${diff} out of 16 bits`);
      n++;
      if (diff < 0) {                                                // x step
        if (cx) throw new Error('a clamped x axis stepped');
        ptr += ax.neg ? -1 : 1;
        cell = map[ptr];
        if (cell) { side = 0; break; }
        iy += dx; diff += dx;
      } else {
        if (cy) throw new Error('a clamped y axis stepped');
        ptr += ay.neg ? -32 : 32;
        cell = map[ptr];
        if (cell) { side = 1; break; }
        diff -= dy;
      }
      if (iy > 65535) throw new Error('sdx wrapped');
    }
    const perp = side === 0 ? iy : u16(iy - diff);
    if (stats) {
      stats.maxAbsDiff = Math.max(stats.maxAbsDiff || 0, Math.abs(diff));
      stats.maxSdx = Math.max(stats.maxSdx || 0, iy);
      if (cx || cy) { stats.clamped = (stats.clamped || 0) + 1; stats.maxOtherWhenClamped = Math.max(stats.maxOtherWhenClamped || 0, cx ? u16(iy - diff) : iy); }
      stats.minAbsV = Math.min(stats.minAbsV ?? 1e9, Math.max(Math.abs(rdx), Math.abs(rdy)));
    }
    dist[j] = perp; hh[j] = HGT[Math.min(perp >> 3, 1535)]; pi[j] = ((cell - 1) * 2 + side) & 7;
    steps += n; maxSteps = Math.max(maxSteps, n);
    rdx = s16(rdx + s.stx); rdy = s16(rdy + s.sty);
  }
  return { hh, pi, dist, steps, maxSteps, N, colw };
}

/** For information (CONTRACT (a) 4): v4's cast with Doom's delta rule D = RECIP[|v| >> 4] (no normalisation), the rest as v4. */
export function castDoomRule(map, pose0, colw) {
  const pose = castPos(pose0), N = 128 / colw, s = frameSetup(pose, N);
  const fx = pose.x & 255, fy = pose.y & 255, p0 = (pose.y >> 8) * 32 + (pose.x >> 8);
  const hh = new Uint8Array(N), pi = new Uint8Array(N), dist = new Uint16Array(N);
  const axis = (v, f) => {
    if (v === 0) return { neg: false, step: 32767, sd: 65535 };
    const neg = v < 0, D = RECIP[Math.min(Math.abs(v), 8191) >> 4], m = neg ? f : 256 - f;
    return { neg, step: Math.min(D, 32767), sd: Math.min(65535, Math.floor(m * D / 256)) };
  };
  let rdx = s.rdx, rdy = s.rdy;
  for (let j = 0; j < N; j++) {
    const ax = axis(rdx, fx), ay = axis(rdy, fy);
    let sdx = ax.sd, sdy = ay.sd, ptr = p0, side = 0, cell = 0;
    for (;;) {
      if (sdx < sdy) { sdx = u16(sdx + ax.step); ptr += ax.neg ? -1 : 1; side = 0; } else { sdy = u16(sdy + ay.step); ptr += ay.neg ? -32 : 32; side = 1; }
      if (ptr < 0 || ptr >= 1024) return null;
      cell = map[ptr];
      if (cell) break;
    }
    const perp = side === 0 ? u16(sdx - ax.step) : u16(sdy - ay.step);
    dist[j] = perp; hh[j] = HGT[Math.min(perp >> 3, 1535)]; pi[j] = ((cell - 1) * 2 + side) & 7;
    rdx = s16(rdx + s.stx); rdy = s16(rdy + s.sty);
  }
  return { hh, pi, dist, N };
}

/** Rays of two casts that differ: { dist, pixels (hh or pi) }. */
export function rayDiffs(a, b) {
  let dist = 0, pixels = 0;
  for (let j = 0; j < a.hh.length; j++) { if (a.dist[j] !== b.dist[j]) dist++; if (a.hh[j] !== b.hh[j] || a.pi[j] !== b.pi[j]) pixels++; }
  return { dist, pixels };
}
