"use strict";
// lib.mjs -- shared by the E0 look tools (CONTRACT.md): the stored walk, the frame geometry, window pictures as colours, frame sets, the swim
// metric, PNG output.  No dependencies; reads production files, changes none.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { deflateSync, deflateRawSync, inflateRawSync } from 'node:zlib';
import { castFrame, frameSetup, castPos, axisRef, rowAddr, VIEW, s16, u16 } from '../../../../src/tools/raycast-ref.js';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, '..', '..', '..', '..');
export const BUILD = join(HERE, 'build');                 // generated, ignored by git (arcade/spike/**/build/)
export const W = 128, H = 96, NPIX = W * H;
export const sha = (b) => createHash('sha256').update(b).digest('hex');

// ---- the walk ----------------------------------------------------------------------------------------------------------------
export function loadWalk(file = join(HERE, 'walk.json')) {
  const text = readFileSync(file, 'utf8'), j = JSON.parse(text);
  const maps = j.maps.map((s) => new Uint8Array(Buffer.from(s, 'base64')));
  const walks = {};
  for (const [k, rows] of Object.entries(j.walks)) walks[k] = rows.map(([tick, x, y, a, m]) => ({ tick, x, y, a, mi: m, map: maps[m] }));
  return { walks, maps, attrs: { top: j.attrs.top, bottom: j.attrs.bottom }, sha: sha(text) };
}
/** CONTRACT section 7: the stills ({ name, pose, map }) and the animation segments ([start, length] of the win walk). */
export function stillPoses(walk) {
  const m0 = walk.walks.win[0].map, n = walk.walks.win.length;
  const fixed = [['start', 640, 7296, 34], ['corridor', 2944, 7040, 0], ['corner', 2944, 7040, 32]].map(([name, x, y, a]) => ({ name, x, y, a, map: m0 }));
  const walked = [25, 50, 75].map((p) => { const i = Math.floor(n * p / 100); return { ...walk.walks.win[i], name: `walk${p}` }; });
  return [...fixed, ...walked];
}
export const SEG_LEN = 90;
export const segments = (walk) => [10, 45, 80].map((p) => ({ name: `${p}%`, start: Math.floor(walk.walks.win.length * p / 100), length: SEG_LEN }));

// ---- geometry (CONTRACT section 2) -------------------------------------------------------------------------------------------
/** { cast (the reference's), rays: [{ hd, ht, u, face }] } for one pose and map. */
export function geometry(map, pose, colw = 4) {
  const cast = castFrame(map, pose, colw), N = 128 / colw, p = castPos(pose), s = frameSetup(p, N);
  const fx = p.x & 255, fy = p.y & 255, p0 = (p.y >> 8) * 32 + (p.x >> 8), rays = [];
  let rdx = s.rdx, rdy = s.rdy;
  for (let j = 0; j < N; j++) {
    const ax = axisRef(rdx, fx), ay = axisRef(rdy, fy);
    let sdx = ax.sd, sdy = ay.sd, ptr = p0, side = 0, cell = 0;
    for (;;) {
      if (sdx < sdy) { sdx = u16(sdx + ax.step); ptr += ax.neg ? -1 : 1; side = 0; } else { sdy = u16(sdy + ay.step); ptr += ay.neg ? -32 : 32; side = 1; }
      cell = map[ptr];
      if (cell) break;
    }
    const perp = side === 0 ? u16(sdx - ax.step) : u16(sdy - ay.step);
    const cx = ptr % 32, cy = Math.floor(ptr / 32);
    if (perp !== cast.dist[j] || (((cell - 1) * 2 + side) & 7) !== cast.pi[j]) throw new Error(`geometry: ray ${j} differs from the reference (${JSON.stringify(pose)})`);
    const px = p.x / 256, py = p.y / 256;
    let t, u, face;
    if (side === 0) {
      if (rdx === 0) throw new Error('geometry: an x hit with a zero x component');
      const line = cx + (rdx > 0 ? 0 : 1); t = (line - px) / rdx; u = py + t * rdy - cy; face = `x${line}:${cy}:${rdx > 0 ? '+' : '-'}`;
    } else {
      if (rdy === 0) throw new Error('geometry: a y hit with a zero y component');
      const line = cy + (rdy > 0 ? 0 : 1); t = (line - py) / rdy; u = px + t * rdx - cx; face = `y${line}:${cx}:${rdy > 0 ? '+' : '-'}`;
    }
    const d = Math.max(t * 4096, 1 / 256);                  // (a viewer exactly on a cell edge can be at distance 0)
    rays.push({ face, u: Math.min(1, Math.max(0, u)), uRaw: u, hd: cast.hh[j], ht: 48 / d });
    rdx = s16(rdx + s.stx); rdy = s16(rdy + s.sty);
  }
  return { cast, rays, colw };
}

// ---- window pictures as colours ----------------------------------------------------------------------------------------------
const norm = (c) => (c === 8 ? 0 : c);                      // bright black is black
/** The attributes of a v4 view: 768 bytes, the window's top six cell rows `top`, bottom six `bottom`. */
export function viewAttrs({ top, bottom }) {
  const a = new Uint8Array(768);
  for (let cy = 0; cy < 12; cy++) a.fill(cy < 6 ? top : bottom, (VIEW.CY + cy) * 32 + VIEW.CX, (VIEW.CY + cy) * 32 + VIEW.CX + 16);
  return a;
}
/** The 128 x 96 window of a display file ({ 6,144 bitmap, 768 attrs }) as colour indices 0..15. */
export function windowColours(bitmap, attrs) {
  const out = new Uint8Array(NPIX);
  for (let r = 0; r < H; r++) {
    const row = rowAddr(VIEW.Y0 + r) + VIEW.X0, arow = (VIEW.CY + (r >> 3)) * 32 + VIEW.CX;
    for (let x = 0; x < W; x++) {
      const a = attrs[arow + (x >> 3)], bright = a & 0x40 ? 8 : 0;
      out[r * W + x] = norm((((bitmap[row + (x >> 3)] >> (7 - (x & 7))) & 1) ? a & 7 : (a >> 3) & 7) + bright);
    }
  }
  return out;
}
/** A window picture from a wall pixel function ink(j, s, r) -> 0 / 1, on the reference's silhouette, with the view attributes. */
export function paintWalls(geo, attrs, ink) {
  const bitmap = new Uint8Array(6144), { colw, rays } = geo;
  for (let r = 0; r < H; r++) {
    const d = r >= 48 ? r - 48 : 47 - r;
    for (let j = 0; j < rays.length; j++) {
      if (d >= rays[j].hd) continue;
      for (let s = 0; s < colw; s++) { const x = j * colw + s; if (ink(j, s, r)) bitmap[rowAddr(VIEW.Y0 + r) + VIEW.X0 + (x >> 3)] |= 0x80 >> (x & 7); }
    }
  }
  return windowColours(bitmap, attrs);
}

// ---- frame sets --------------------------------------------------------------------------------------------------------------
export const FORMAT = 'ray-look-frames-1';
const pack = (f) => { if (f.length !== NPIX) throw new Error(`a frame must be ${NPIX} colour indices`); return deflateRawSync(f, { level: 9 }).toString('base64'); };
const unpack = (s) => new Uint8Array(inflateRawSync(Buffer.from(s, 'base64')));
/** set: { name, colw, walkSha, walks: { win: [frame], lose: [frame] }, stills: [{ name, frame }] }; a frame is 12,288 colour indices. */
export function writeFrameSet(file, set) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ format: FORMAT, name: set.name, colw: set.colw, walkSha: set.walkSha,
    walks: Object.fromEntries(Object.entries(set.walks).map(([k, v]) => [k, v.map(pack)])), stills: set.stills.map((s) => ({ name: s.name, frame: pack(s.frame) })) }));
}
export function readFrameSet(file, walk) {
  const j = JSON.parse(readFileSync(file, 'utf8'));
  if (j.format !== FORMAT) throw new Error(`${file}: not a ${FORMAT} file`);
  if (walk && j.walkSha !== walk.sha) throw new Error(`${file}: made from another walk.json; make the frames again`);
  const set = { name: j.name, colw: j.colw, walkSha: j.walkSha, walks: Object.fromEntries(Object.entries(j.walks).map(([k, v]) => [k, v.map(unpack)])),
    stills: j.stills.map((s) => ({ name: s.name, frame: unpack(s.frame) })) };
  if (walk) for (const [k, v] of Object.entries(set.walks)) if (v.length !== walk.walks[k].length) throw new Error(`${file}: walk ${k} has ${v.length} frames, expected ${walk.walks[k].length}`);
  return set;
}

// ---- the swim metric (CONTRACT sections 3 and 4) -----------------------------------------------------------------------------
export function pairMetric(f0, f1, g0, g1) {
  const colw = g0.colw, N = g0.rays.length, B = g1.rays;
  let wall = 0, flick = 0, cmp = 0, bad = 0;
  for (let j = 0; j < N; j++) {
    const a = g0.rays[j];
    let best = -1, bd = Infinity;
    for (let k = 0; k < N; k++) if (B[k].face === a.face) { const d = Math.abs(B[k].u - a.u); if (d < bd) { bd = d; best = k; } }
    let ok = best >= 0;
    if (ok) {
      const nb = [best - 1, best + 1].filter((k) => k >= 0 && k < N && B[k].face === a.face).map((k) => Math.abs(B[k].u - B[best].u));
      ok = nb.length > 0 && bd <= 0.5 * Math.max(...nb) + 1e-9;
    }
    for (let r = 0; r < H; r++) {
      const up = r < 48, d = up ? 47 - r : r - 48;
      if (d >= a.hd) continue;
      for (let s = 0; s < colw; s++) {
        const at = r * W + j * colw + s;
        wall++; if (f0[at] !== f1[at]) flick++;
        if (!ok) continue;
        const b = B[best], d1 = Math.round((d + 0.5) / a.ht * b.ht - 0.5);
        if (d1 < 0 || d1 >= b.hd || d1 >= 48) continue;
        cmp++; if (f0[at] !== f1[(up ? 47 - d1 : 48 + d1) * W + best * colw + s]) bad++;
      }
    }
  }
  return { wall, flick, cmp, bad };
}
export const CLASSES = ['moving', 'all', 'turn', 'walk'];
/** The classes a pair of walk frames belongs to ([] when the ticks are not consecutive). */
export function pairClasses(p, q) {
  if (q.tick !== p.tick + 1) return [];
  const posSame = p.x === q.x && p.y === q.y, angSame = p.a === q.a, mapSame = p.mi === q.mi;
  const out = ['all'];
  if (!(posSame && angSame && mapSame)) out.push('moving');
  if (!angSame && posSame && mapSame) out.push('turn');
  if (!posSame && angSame && mapSame) out.push('walk');
  return out;
}
/** Geometry of every frame of a walk. */
export const walkGeometry = (rows, colw) => rows.map((p) => geometry(p.map, p, colw));
/** { moving: { pairs, swim, flicker, coverage, compared, wallPixels }, ... } of one walk's frames. */
export function swim(rows, geos, frames) {
  const sum = Object.fromEntries(CLASSES.map((c) => [c, { pairs: 0, wall: 0, flick: 0, cmp: 0, bad: 0 }]));
  for (let i = 0; i + 1 < rows.length; i++) {
    const cls = pairClasses(rows[i], rows[i + 1]);
    if (!cls.length) continue;
    const m = pairMetric(frames[i], frames[i + 1], geos[i], geos[i + 1]);
    for (const c of cls) { sum[c].pairs++; for (const k of ['wall', 'flick', 'cmp', 'bad']) sum[c][k] += m[k]; }
  }
  const pc = (a, b) => (b ? 100 * a / b : 0);
  return Object.fromEntries(Object.entries(sum).map(([c, o]) => [c, { pairs: o.pairs, swim: pc(o.bad, o.cmp), flicker: pc(o.flick, o.wall), coverage: pc(o.cmp, o.wall), compared: o.cmp, wallPixels: o.wall }]));
}

// ---- PNG and colours ---------------------------------------------------------------------------------------------------------
/** Spectrum colours: levels 0xCC, BRIGHT 0xFF; both blacks black.  Index bit 0 blue, 1 red, 2 green, +8 bright. */
export const PALETTE = Array.from({ length: 16 }, (_, i) => { const L = i & 8 ? 0xFF : 0xCC; return [(i & 2) ? L : 0, (i & 4) ? L : 0, (i & 1) ? L : 0]; });
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xFFFFFFFF; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function chunk(type, data) {
  const t = Buffer.from(type), out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); t.copy(out, 4); data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([t, data])), 8 + data.length);
  return out;
}
/** An 8-bit palette PNG of w x h indices into `palette` ([r, g, b] each). */
export function png(idx, w, h, palette = PALETTE) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 3;
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = idx[y * w + x];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('PLTE', Buffer.from(palette.flat())),
    chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
/** Nearest-neighbour scale of an index image. */
export function scale(idx, w, h, k) {
  const out = new Uint8Array(w * k * h * k);
  for (let y = 0; y < h * k; y++) for (let x = 0; x < w * k; x++) out[y * w * k + x] = idx[Math.floor(y / k) * w + Math.floor(x / k)];
  return out;
}

/** mulberry32: the seeded generator of the noise look and of the A/B page's order. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
