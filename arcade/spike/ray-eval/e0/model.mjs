"use strict";
// E0: the JS cost model.  It ONLY ranks candidates for exact measurement (CONTRACT.md section 1); none of its figures is a result.
// Frame features that follow the paths of ray.asm (v4), weights fitted by least squares to exact TSRun samples (search.mjs).
import { R } from './lib.mjs';

export const NF = 34;
const ones = (m) => { let n = 0; for (; m; m >>= 1) n += m & 1; return n; };
/** T of the generated multiply routine for the m byte (kind 1: 0 means 256), as gen_mul writes it. */
function mulCost(m, kind) {
  if (!m) return kind ? 18 : 20;
  let low = 0; while (!((m >> low) & 1)) low++;
  let t = 20;
  for (let b = low; b < 8; b++) t += (m >> b) & 1 ? 27 : 16;
  return t;
}
/** -> features(pose, f): fills f (Float64Array(NF)) for the pose on def's map with colw columns. */
export function featureFn(def, colw) {
  const N = 128 / colw, RPB = 8 / colw, map = def.map;
  // per angle and ray: both direction components, normalised once
  const V = new Int32Array(256 * N * 2), D = new Int32Array(256 * N * 2), E = new Int8Array(256 * N * 2);
  for (let a = 0; a < 256; a++) {
    const s = R.frameSetup({ a }, N);
    let rdx = s.rdx, rdy = s.rdy;
    for (let j = 0; j < N; j++) {
      for (const [k, v] of [[0, rdx], [1, rdy]]) {
        const i = (a * N + j) * 2 + k;
        V[i] = v;
        if (v) { let w = Math.min(Math.abs(v), 8191), e = 0; while (w < 2048) { w <<= 1; e++; } E[i] = e; D[i] = R.RECIP[w >> 4] * 2 ** e; }
      }
      rdx = R.s16(rdx + s.stx); rdy = R.s16(rdy + s.sty);
    }
  }
  const sd = [0, 0], step = [0, 0], hh = new Int32Array(8);
  return function features(pose, f) {
    f.fill(0);
    f[0] = 1;
    const fx = pose.x & 255, fy = pose.y & 255, a = pose.a;
    const mb = [[fx, -fx & 255], [fy, -fy & 255]];          // [axis][0: negative direction (kind 0), 1: positive (kind 1)]
    for (const pair of mb) for (let kind = 0; kind < 2; kind++) {
      const m = pair[kind];
      if (!m) { f[3 + kind] += 1; continue; }
      let low = 0; while (!((m >> low) & 1)) low++;
      f[1] += ones(m); f[2] += 8 - low;
    }
    f[5] = R.COS[a] < 0 ? 1 : 0; f[6] = R.COS[(a + 192) & 255] < 0 ? 1 : 0;
    const p0 = (pose.y >> 8) * 32 + (pose.x >> 8);
    let quad = -1;
    for (let j = 0; j < N; j++) {
      let q = 0;
      for (let k = 0; k < 2; k++) {
        const i = (a * N + j) * 2 + k, v = V[i], frac = k ? fy : fx;
        if (v === 0) { sd[k] = 65535; step[k] = 32767; f[7] += 1; continue; }
        const neg = v < 0, e = E[i], d = D[i], m = neg ? frac : 256 - frac, abs = neg ? -v : v;
        if (neg) { q |= 1 << k; f[17 + k] += 1; }
        if (e === 0) f[abs > 8191 ? 9 : 8] += 1;
        else if (e <= 3) f[9 + e] += 1;
        else { f[13] += 1; f[14] += e; }
        step[k] = d > 32767 ? 32767 : d;
        sd[k] = Math.min(65535, Math.floor(m * d / 256));
        if (d >= 65536) {
          f[15] += 1;
          if (m > 0 && m < 256) { f[16] += ones(m); f[33] += Math.abs(e - 8) + 1; }
        } else {
          f[19] += mulCost(m & 255, neg ? 0 : 1);
          if (d > 32767) f[20] += 1;
        }
      }
      if (q !== quad) { f[21] += 1; quad = q; }
      const xs = q & 1 ? -1 : 1, ys = q & 2 ? -32 : 32;
      let sdx = sd[0], sdy = sd[1], ptr = p0, side, cell;
      for (;;) {
        if (sdx < sdy) { sdx = (sdx + step[0]) & 0xFFFF; ptr += xs; side = 0; f[22] += 1; }
        else {
          sdy = (sdy + step[1]) & 0xFFFF; side = 1; f[23] += 1;
          if (ys > 0 ? (ptr & 255) + 32 > 255 : (ptr & 255) < 32) f[24] += 1;
          ptr += ys;
        }
        cell = map[ptr];
        if (cell) break;
      }
      const perp = (side ? sdy - step[1] : sdx - step[0]) & 0xFFFF;
      if (side) f[25] += 1;
      if ((perp >> 3) >= 1536) f[26] += 1;
      const p = j & (RPB - 1);
      hh[p] = R.HGT[Math.min(perp >> 3, 1535)] * 4 + p;
      if (p === RPB - 1) {
        // the byte column: sort the keys (rw_column's compare-and-swap network), then the thresholds
        const cas = (x, y) => { if (hh[x] < hh[y]) { const t = hh[x]; hh[x] = hh[y]; hh[y] = t; f[27] += 1; } };
        if (RPB === 2) cas(0, 1);
        else { cas(0, 1); cas(2, 3); cas(0, 2); cas(1, 3); cas(1, 2); }
        let prev = -1;
        for (let k = 0; k < RPB; k++) {
          const h = hh[k] >> 2;
          if (h === 0) { f[32] += 1; break; }
          if (h === 48) f[28] += 1;
          else if (h === prev) f[29] += 1;
          else { f[30] += 1; if (h & 1) f[31] += 1; prev = h; }
        }
      }
    }
    return f;
  };
}
/** Least squares (normal equations, a small ridge, Gaussian elimination): rows of features -> weights. */
export function fit(rows, y) {
  const A = Array.from({ length: NF }, () => new Float64Array(NF + 1));
  for (let r = 0; r < rows.length; r++) {
    const f = rows[r];
    for (let i = 0; i < NF; i++) { if (!f[i]) continue; for (let j = 0; j < NF; j++) A[i][j] += f[i] * f[j]; A[i][NF] += f[i] * y[r]; }
  }
  for (let i = 0; i < NF; i++) A[i][i] += 1e-6;
  for (let c = 0; c < NF; c++) {
    let piv = c; for (let r = c + 1; r < NF; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < NF; r++) {
      if (r === c || !A[r][c]) continue;
      const k = A[r][c] / A[c][c];
      for (let j = c; j <= NF; j++) A[r][j] -= k * A[c][j];
    }
  }
  return Float64Array.from({ length: NF }, (_, i) => A[i][NF] / A[i][i]);
}
export const dot = (w, f) => { let s = 0; for (let i = 0; i < NF; i++) s += w[i] * f[i]; return s; };
