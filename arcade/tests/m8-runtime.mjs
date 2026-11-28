"use strict";
// m8-runtime.mjs -- runtime v4 (the raycaster), pictures and boot, against the JS reference of m8-common.mjs (written from
// docs/ARCADE_RAYCASTER_CONTRACT.md and the "As built" rules, not from the Z80 sources).  On TSRun with the stock ROMs.
//  1. runtime.json (version 4, the contract's constants and routines), the size, the memory map;
//  2. boot: ray mode and its refusals, the tables, the map loader (RLE variants, clamps, the ring), the window's attributes in both files;
//  3. walls: >= 200 poses per column width (random maps 16 x 16 .. 32 x 32 and the spike's; fractions of exactly 0, axis-aligned angles and every angle
//     at one place, 0.2 cells from a wall, long corridors, rays parallel to an axis), both display files, bitmap preloaded with garbage: the window equals
//     the reference, everything else unchanged, the ray arrays equal;
//  4. billboards: dense random scenes (sizes 8..48, frames and the frame clamp, behind the viewer, at the view's edges, outside the map, overlapping,
//     hidden behind walls) against the reference column scaler, BB_TAB;
//  5. whole games: VIEW / SHOW / HIDE / SETWALL / HUD text and tiles (also into the window) at frame_div 1..3, the picture after every refresh.
//   node arcade/tests/m8-runtime.mjs        (M8_QUICK=1: shorter)
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from './m8-common.mjs';
import { rng, randomTiles } from './m3-scenes.mjs';
const { makeChecks, rd8, rd16, op, hex } = R;

const QUICK = !!process.env.M8_QUICK;
const { check, finish } = makeChecks();
const rt = R.runtime(), S = rt.syms;
console.log('Runtime v4: the raycaster, pictures and boot (stock TS2068, TSRun)\n');

// ==================================================================================================================
console.log('1. runtime.json, size, memory map');
{
  const json = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../build/v4/runtime.json'), 'utf8'));
  const K = json.constants, Y = json.symbols;
  check('runtime.json: version 4; DIV_VIEW $40, WORLD_RAM $EA00, BB_TAB $E100 (BB_ENT 4), GAME_VARS $E200-$E9FF, MAX_FRAMES 32, SPR_ENT 8, SPR_FRAME_OFF 6, VIEW_W 128, VIEW_H 96',
    json.version === 4 && K.DIV_VIEW === 0x40 && K.WORLD_RAM === 0xEA00 && K.BB_TAB === 0xE100 && K.BB_ENT === 4 && K.GAME_VARS_BASE === 0xE200 &&
    K.GAME_VARS_LIMIT === 0xE9FF && K.MAX_FRAMES === 32 && K.SPR_ENT === 8 && K.SPR_FRAME_OFF === 6 && K.VIEW_W === 128 && K.VIEW_H === 96);
  const routines = ['RT_VIEW', 'RT_COSA', 'RT_SINA', 'RT_FXMUL', 'RT_WALL', 'RT_SETWALL', 'RT_SHOW', 'RT_SHOWF', 'RT_HIDE', 'RT_HIT', 'RT_ARGS', 'RA_X', 'RA_Y', 'RA_V'];
  check('runtime.json lists the routines of contract section 2 (and keeps the v3 ones; no RT_CAMERA / RT_TILEHIT)', routines.every((k) => Y[k] !== undefined || K[k] !== undefined) &&
    Y.RT_CAMERA === undefined && Y.RT_TILEHIT === undefined && Y.RT_PRINTS !== undefined && Y.RT_STICK !== undefined, routines.filter((k) => Y[k] === undefined && K[k] === undefined).join(','));
  const used = rt.usage.per[0] + rt.usage.per[1];
  check(`the runtime fits DOCK chunks 0-1: ${used} of 16,384 bytes (ray module ${rt.usage.mods.find((m) => m.name === 'ray').size} bytes)`, S.RT_END <= 0x4000 && used <= 16384);
  check('memory map: tables in the former pool A ($C080-$CDFF), BREC in WORLD_RAM after the map, DIST in POOL_B, the RAM routines in $5B00-$5FFF, the DDA loop and the cast\'s multiplies uncontended below the NOVIEW pool, V4VARS below $E1C0',
    S.RAY_PATM >= 0xC080 && S.RAY_HHR + 0x80 <= 0xCE00 && S.RAY_HGT + 1536 <= S.RAY_HHR && S.RAY_BREC >= S.MAP_RAM + 0x400 && S.RAY_BREC + 0x100 <= 0xF200 &&
    S.RAY_DISTL >= 0xF200 && S.RAY_BCODE + S.RAY_BCODE_LEN <= S.RAY_DISTL && S.RAY_RAM === 0x5B00 && S.RAY_MUL_END <= 0x6000 && S.R4_END <= 0xE1C0 &&
    S.DDA === S.RAY_FAST && S.RAY_FAST >= 0xC000 && S.RAY_FAST_END <= S.RAY_FAST + S.RAY_FAST_LEN && S.RAY_FAST + S.RAY_FAST_LEN <= S.NV_POOL_A);
}

// ==================================================================================================================
console.log('\n2. Boot: ray mode, tables, the map loader, attributes');
{
  const r = rng(801);
  const cells = R.randomCells(r, 20, 13);
  const g = R.rayGame({ view: { colw: 4, mw: 20, mh: 13, cells, top: 0x45, bottom: 0x0E } });
  const m = R.bootIdle(g, 4);
  check('DIV_EXT | DIV_VIEW and a valid view_desc: ray mode; colw 4 = 32 rays, 2 a byte; map 20 x 13', rd8(m, S.V_RAY) === 1 && rd8(m, S.VD_COLW) === 4 && rd8(m, S.VD_NRAY) === 32 &&
    rd8(m, S.VD_RPB) === 2 && rd8(m, S.VD_MAPW) === 20 && rd8(m, S.VD_MAPH) === 13 && rd16(m, S.VD_XMAX) === 20 * 256 - 1 && rd16(m, S.VD_YMAX) === 13 * 256 - 1);
  let bad = 0;
  for (let a = 0; a < 256; a++) if (R.s16(rd16(m, S.RAY_COS + 2 * a)) !== R.COS[a]) bad++;
  check('the cosine table: C[a] of the contract (Q mirrored), all 256', bad === 0, `${bad} differ`);
  // the reciprocals in their two forms (layout.inc): n = 128..383 split by byte, indexed by n AND 255 (the cast); n = 0..127 as words (billboards).
  // Every byte of the 768 is checked; the cast uses no n above 383 (|v| <= 6143 for every ray of both widths: checked below).
  bad = 0;
  for (let n = 128; n < 384; n++) if (rd8(m, S.RAY_RECL + (n & 255)) !== (R.RECIP[n] & 255) || rd8(m, S.RAY_RECH + (n & 255)) !== (R.RECIP[n] >> 8)) bad++;
  for (let n = 0; n < 128; n++) if (rd16(m, S.RAY_RECLO + 2 * n) !== R.RECIP[n]) bad++;
  check('the reciprocal table: min(65535, floor(65536 / n)), n = 128..383 split by byte at n AND 255, n = 0..127 as words', bad === 0 &&
    S.RAY_RECL === S.RAY_RECIP && S.RAY_RECH === S.RAY_RECIP + 256 && S.RAY_RECLO === S.RAY_RECIP + 512 && S.RAY_RECIP_LEN === 768 && (S.RAY_RECL & 255) === 0, `${bad} differ`);
  let vmax = 0;
  for (const N of [32, 64]) for (let a = 0; a < 256; a++) { const s = R.frameSetup({ a }, N); let x = s.rdx, y = s.rdy; for (let j = 0; j < N; j++) { vmax = Math.max(vmax, Math.abs(x), Math.abs(y)); x = R.s16(x + s.stx); y = R.s16(y + s.sty); } }
  check(`no ray component reaches 6144, over every angle and ray of both widths (the largest is ${vmax}): the split table and the uncapped normalisation cover every ray`, vmax < 6144);
  bad = 0;
  for (let i = 0; i < 1536; i++) if (rd8(m, S.RAY_HGT + i) !== R.HGT[i]) bad++;
  check('the height table: 48 up to i = 32, then floor(1536 / i), 1,536 entries', bad === 0, `${bad} differ`);
  const exp = R.loadMap(R.rleEncode(cells), 20, 13);
  bad = 0;
  for (let i = 0; i < 1024; i++) if (rd8(m, S.MAP_RAM + i) !== exp[i]) bad++;
  check('the map: 20 x 13 cells at stride 32, the rest of the 32 x 32 array type 1', bad === 0 && rd8(m, S.MAP_RAM + 13 * 32 + 5) === 1 && rd8(m, S.MAP_RAM + 2 * 32 + 25) === 1, `${bad} differ`);
  let attrOk = true;
  for (const base of [0x5800, 0x7800]) for (let cy = 0; cy < 24; cy++) for (let cx = 0; cx < 32; cx++) {
    const inWin = cy >= 6 && cy < 18 && cx >= 8 && cx < 24, v = rd8(m, base + cy * 32 + cx);
    if (inWin ? v !== (cy < 12 ? 0x45 : 0x0E) : v !== 0x38) attrOk = false;
  }
  check('the 192 window cells of both display files: attr_top in rows 6-11, attr_bottom in rows 12-17; the other cells BG_ATTR', attrOk);
  const pat = [0x81, 0x18, 0xF0, 0x0F, 0x3C, 0xC3, 0x55, 0xAA, 0x11, 0x22, 0x44, 0x88, 0x01, 0x80, 0x7E, 0xE7];
  const g2 = R.rayGame({ view: { colw: 2, mw: 8, mh: 8, cells: R.randomCells(r, 8, 8), patterns: pat } });
  const m2 = R.bootIdle(g2, 4);
  bad = 0;
  for (let p = 0; p < 4; p++) for (let pi = 0; pi < 8; pi++) for (let k = 0; k < 2; k++) if (rd8(m2, S.RAY_PATM + 16 * p + 2 * pi + k) !== (pat[2 * pi + k] & R.colMask(2, p))) bad++;
  check('colw 2: 64 rays, 4 a byte; the game\'s 16 pattern bytes, masked per position', rd8(m2, S.VD_NRAY) === 64 && rd8(m2, S.VD_RPB) === 4 && bad === 0, `${bad} differ`);
  // RLE variants
  const variants = [
    ['32 x 32 random, with zeros on its outer ring (forced to 1)', 32, 32, (() => { const c = R.randomCells(r, 32, 32, 0.3); c[5] = 0; c[31 * 32 + 7] = 0; c[9 * 32] = 0; c[17 * 32 + 31] = 0; return c; })(), null],
    ['4 x 4, the smallest', 4, 4, Uint8Array.from([1, 2, 3, 4, 4, 0, 0, 1, 2, 0, 0, 3, 1, 1, 1, 1]), null],
    ['32 x 4 with runs of 255', 32, 4, Uint8Array.from({ length: 128 }, (_, i) => (i < 40 || i >= 96 || i % 32 === 0 || i % 32 === 31 ? 2 : 0)), null],
    ['values above 4 read as 4', 6, 6, null, [6, 7, 30, 1, 0]],
    ['a short list leaves the rest 1', 10, 10, null, [12, 3, 5, 0, 0]],
    ['extra pairs after map_w x map_h cells are ignored', 5, 5, null, [25, 2, 200, 0, 50, 3, 0]],
    ['an empty list (count 0 first): every cell 1', 7, 9, null, [0]],
  ];
  for (const [label, mw, mh, cellsV, rle] of variants) {
    const v = { colw: 4, mw, mh, cells: cellsV ?? new Uint8Array(mw * mh), rle: rle ?? undefined };
    const gv = R.rayGame({ view: v });
    const mv = R.bootIdle(gv, 3);
    const e = R.loadMap(rle ?? R.rleEncode(cellsV), mw, mh);
    let b = 0, ringOk = true;
    for (let i = 0; i < 1024; i++) if (rd8(mv, S.MAP_RAM + i) !== e[i]) b++;
    for (let t = 0; t < 32; t++) for (const p of [t, 31 * 32 + t, t * 32, t * 32 + 31]) if (rd8(mv, S.MAP_RAM + p) === 0) ringOk = false;
    check(`map loader: ${label}`, b === 0 && ringOk && rd8(mv, S.V_RAY) === 1, `${b} differ`);
  }
  // refusals: non-ray mode, nothing of the view written
  const good = { colw: 4, mw: 16, mh: 16, cells: R.spikeMap(16) };
  const refusals = [
    ['DIV_VIEW without DIV_EXT', { view: good, divBits: 0x40 }],
    ['DIV_EXT without DIV_VIEW', { view: good, divBits: 0x80 }],
    ['colw 3', { view: { ...good, desc: [3, 16, 16, 0x47, 0x4F, 0x00, 0xBF, 0, 0, 0] } }],
    ['colw 8', { view: { ...good, desc: [8, 16, 16, 0x47, 0x4F, 0x00, 0xBF, 0, 0, 0] } }],
    ['map_w 3', { view: { ...good, desc: [4, 3, 16, 0x47, 0x4F, 0x00, 0xBF, 0, 0, 0] } }],
    ['map_w 33', { view: { ...good, desc: [4, 33, 16, 0x47, 0x4F, 0x00, 0xBF, 0, 0, 0] } }],
    ['map_h 3', { view: { ...good, desc: [4, 16, 3, 0x47, 0x4F, 0x00, 0xBF, 0, 0, 0] } }],
    ['map_h 33', { view: { ...good, desc: [4, 16, 33, 0x47, 0x4F, 0x00, 0xBF, 0, 0, 0] } }],
    ['map_src outside the game image and the bank window ($3F00; $4000-$7FFF is the window since banking B1)', { view: { ...good, desc: [4, 16, 16, 0x47, 0x4F, 0x00, 0x3F, 0, 0, 0] } }],
    ['patterns outside the game image', { view: { ...good, desc: [4, 16, 16, 0x47, 0x4F, 0x00, 0xBF, 0x00, 0xC0, 0] } }],
    ['patterns ending past $BFFF', { view: { ...good, desc: [4, 16, 16, 0x47, 0x4F, 0x00, 0xBF, 0xF5, 0xBF, 0] } }],
    ['view_desc pointer $C000', { view: good, viewPtr: 0xC000 }],
    ['view_desc pointer $7FF8', { view: good, viewPtr: 0x7FF8 }],
  ];
  for (const [label, spec] of refusals) {
    const gr = R.rayGame(spec);
    const mr = R.bootIdle(gr, 4);
    let z = true;
    for (let i = 0; i < 0x400; i++) if (rd8(mr, S.MAP_RAM + i) !== 0) z = false;
    check(`refused (non-ray mode, nothing of the view written): ${label}`, rd8(mr, S.V_RAY) === 0 && z && rd8(mr, S.VD_COLW) === 0 && rd8(mr, 0x5800 + 6 * 32 + 8) === 0x38 &&
      rd8(mr, S.V_DIV) === 1 && rd16(mr, S.V_TICKS) > 0);
  }
}

// ==================================================================================================================
console.log('\n3. Walls against the reference (bitmap preloaded with garbage, both display files)');
const garbage = (k) => Uint8Array.from({ length: 6144 }, (_, i) => (Math.imul(i + 1, 2654435761 + k) >>> 13) & 255);
function wallSweep(label, colw, mw, mh, cells, poses, rnd) {
  const g = R.rayGame({ view: { colw, mw, mh, cells } });
  const m = R.bootIdle(g, 3);
  const map = R.loadMap(R.rleEncode(cells), mw, mh);
  let ok = 0, bad = 0, first = null, outside = 0, rays = 0, frac0 = 0, axis = 0, vzero = 0, steps = 0, files = [0, 0];
  poses.forEach((pose, k) => {
    const file = (k + (rnd ? rnd.int(0, 1) : 0)) & 1;
    files[file]++;
    const gb = garbage(k * 7 + colw);
    m.ram.set(gb, file ? 0x6000 : 0x4000);
    const got = R.renderAt(m, S, pose, file);
    const cast = R.castFrame(map, pose, colw);
    const exp = gb.slice();
    R.drawWalls(exp, cast);
    const arr = R.rayArrays(m, S, cast.N);
    let rb = 0;
    for (let j = 0; j < cast.N; j++) if (arr.hh[j] !== cast.hh[j] || arr.pi[j] !== cast.pi[j] || arr.dist[j] !== cast.dist[j]) rb++;
    let d = 0, out = 0;
    for (let i = 0; i < 6144; i++) if (exp[i] !== got.bitmap[i]) { d++; const y = ((i >> 8) & 7) | ((i >> 2) & 0x38) | ((i >> 5) & 0xC0), x = i & 31; if (y < 48 || y >= 144 || x < 8 || x >= 24) out++; }
    outside += out;
    if (d === 0 && rb === 0) ok++; else { bad++; first ??= `pose ${JSON.stringify(pose)} file ${file}: ${d} bytes (${out} outside), ${rb} rays`; }
    rays += cast.N; steps += cast.steps;
    if ((pose.x & 255) === 0 || (pose.y & 255) === 0) frac0++;
    if ((pose.a & 63) === 0) axis++;
    if (cast.minV === 0) vzero++;
  });
  check(`${label}: ${ok}/${poses.length} poses equal the reference (window, outside unchanged, ray arrays)`, bad === 0 && outside === 0,
    first ?? `${rays} rays, ${(steps / rays).toFixed(1)} DDA steps a ray; ${frac0} poses on a cell edge, ${axis} axis-aligned, ${vzero} with a ray exactly parallel to an axis; files ${files.join('/')}`);
  return { ok, bad };
}
{
  const r = rng(803);
  let total = { 2: 0, 4: 0 };
  for (const colw of [4, 2]) {
    // the spike's maps and poses
    for (const n of [16, 32]) { const res = wallSweep(`colw ${colw}, the spike's ${n} x ${n} map and its 16 poses`, colw, n, n, R.spikeMap(n), R.spikePoses(n)); total[colw] += res.ok; }
    // random maps, random poses (fractions 0 and axis angles included)
    const maps = QUICK ? [[16, 16], [32, 32]] : [[16, 16], [24, 24], [32, 32], [32, 20], [9, 30]];
    for (const [mw, mh] of maps) {
      const cells = R.randomCells(r, mw, mh, 0.15), map = R.loadMap(R.rleEncode(cells), mw, mh);
      const poses = Array.from({ length: QUICK ? 24 : 48 }, () => R.randomPose(r, map, mw, mh));
      const res = wallSweep(`colw ${colw}, random ${mw} x ${mh} map, random poses`, colw, mw, mh, cells, poses, r);
      total[colw] += res.ok;
    }
    // every angle at one place, on a cell corner (fraction 0 on both axes)
    {
      const cells = R.randomCells(r, 24, 24, 0.12), map = R.loadMap(R.rleEncode(cells), 24, 24);
      let p = R.randomPose(r, map, 24, 24);
      p = { x: p.x & 0xFF00, y: p.y & 0xFF00, a: 0 };
      const poses = Array.from({ length: QUICK ? 64 : 256 }, (_, a) => ({ ...p, a: QUICK ? a * 4 : a }));
      total[colw] += wallSweep(`colw ${colw}, every angle on a cell corner (x, y fractions 0)`, colw, 24, 24, cells, poses).ok;
    }
    // 0.2 cells from a wall, facing it and along it; long corridors
    {
      const mw = 32, mh = 32, cells = new Uint8Array(mw * mh);
      for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) cells[y * mw + x] = x === 0 || y === 0 || x === 31 || y === 31 || y === 8 || y === 10 || (x === 16 && y > 12) ? 1 + ((x + y) & 3) : 0;
      for (let x = 1; x < 31; x += 6) cells[8 * mw + x] = 0;           // doors in the corridor's wall
      const poses = [];
      for (let k = 0; k < (QUICK ? 20 : 40); k++) {
        const x = r.int(2, 29) * 256 + r.pick([0, 51, 128, 205, 255]);
        poses.push({ x, y: 9 * 256 + r.pick([51, 128, 205, 0]), a: r.pick([0, 128, 1, 255, 127, 129, r.int(0, 255)]) });   // the corridor y = 9
        poses.push({ x: 15 * 256 + 205, y: r.int(14, 29) * 256 + r.pick([0, 51, 205]), a: r.pick([0, 64, 192, 128, 63, 65, r.int(0, 255)]) }); // 0.2 from the wall x = 16
      }
      total[colw] += wallSweep(`colw ${colw}, a 30-cell corridor and 0.2 cells from a wall`, colw, mw, mh, cells, poses, r).ok;
    }
    // rays parallel to an axis or close to it: components 0 (never steps), 1..15, 16 (the delta 2^16: the exact 24-bit first distance, e = 7) and 17..19 (a
    // delta above 54,535: without the step cap a second step would wrap); fractions 0, 1 / 255, 30 / 226 (m = 30: the first distance 3,967..11,000)
    {
      const N = 128 / colw, pick = [];
      for (let a = 0; a < 256; a++) {
        const s = R.frameSetup({ a }, N); let x = s.rdx, y = s.rdy; const vs = new Set();
        for (let j = 0; j < N; j++) { vs.add(Math.abs(x)); vs.add(Math.abs(y)); x = R.s16(x + s.stx); y = R.s16(y + s.sty); }
        const key = vs.has(0) ? 0 : [16, 17, 18, 19].some((v) => vs.has(v)) ? 1 : [...vs].some((v) => v < 16) ? 2 : 3;
        if (key < 3) pick.push([key, a]);
      }
      const quota = QUICK ? [3, 4, 3] : [99, 99, 99], used = [0, 0, 0];
      const angles = pick.filter(([key]) => used[key]++ < quota[key]).map((p) => p[1]);
      const cells = R.randomCells(r, 32, 32, 0.08), map = R.loadMap(R.rleEncode(cells), 32, 32);
      const poses = [];
      let big = 0, zero = 0, cap = 0;
      for (const a of angles) for (const [fx, fy] of [[0, 0], [1, 255], [255, 1], [30, 226], [226, 30], [128, 0], [r.int(0, 255), r.int(0, 255)]]) {
        const p = R.randomPose(r, map, 32, 32);
        const pose = { x: (p.x & 0xFF00) | fx, y: (p.y & 0xFF00) | fy, a };
        poses.push(pose);
        const s = R.frameSetup(pose, N); let x = s.rdx, y = s.rdy;
        for (let j = 0; j < N; j++) {
          for (const v of [x, y]) { if (v === 0) { zero++; continue; } const ax = R.axisRef(v, 0); const D = R.RECIP[(Math.abs(v) << ax.e) >> 4] * 2 ** ax.e; if (D >= 65536) big++; else if (D > 54535) cap++; }
          x = R.s16(x + s.stx); y = R.s16(y + s.sty);
        }
      }
      total[colw] += wallSweep(`colw ${colw}, near-axis rays (${angles.length} angles; ${zero} components exactly 0, ${big} with a delta of 2^16 or more, ${cap} with a delta above 54,535)`, colw, 32, 32, cells, poses, r).ok;
      check(`colw ${colw}: the near-axis sweep reached v = 0, the delta >= 65,536 path and deltas the step cap must cut`, zero > 0 && big > 0 && cap > 0, `${zero} / ${big} / ${cap}`);
    }
    // a viewer on the array's outer ring (row 0 / column 0 of a 16 x 16 map, allowed by RT_VIEW's clamp) looking out: the cast is clamped into cells 1..30
    {
      const cells = R.randomCells(r, 16, 16, 0.1), poses = [];
      for (let k = 0; k < 12; k++) poses.push({ x: r.int(256, 15 * 256), y: r.int(0, 255), a: r.int(140, 245) }, { x: r.int(0, 255), y: r.int(256, 15 * 256), a: r.int(75, 180) });
      total[colw] += wallSweep(`colw ${colw}, a viewer on the array's ring looking out of it`, colw, 16, 16, cells, poses, r).ok;
    }
    // the step cap: a 29-cell corridor along y, rays whose x component is 17..19 (a delta above 54,535) and m = 30: the x step comes after 28 cells, and an
    // uncapped delta would wrap the 16-bit side distance and step again at once
    {
      const N = 128 / colw, cells = new Uint8Array(32 * 32), angles = [];
      for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) cells[y * 32 + x] = x < 13 || x > 18 || y === 0 || y === 31 ? 1 + ((x + 2 * y) & 3) : 0;
      for (let a = 0; a < 256; a++) { const s = R.frameSetup({ a }, N); let x = s.rdx; for (let j = 0; j < N; j++) { if (Math.abs(x) >= 17 && Math.abs(x) <= 19) { angles.push(a); break; } x = R.s16(x + s.stx); } }
      const poses = [];
      for (const a of angles) { const up = R.SIN(a) < 0; for (const fx of [30, 226, 40, 216]) poses.push({ x: 15 * 256 + fx, y: up ? 30 * 256 + 128 : 1 * 256 + 128, a }); }
      total[colw] += wallSweep(`colw ${colw}, the step cap: ${angles.length} angles with an x component of 17..19, down a 29-cell corridor`, colw, 32, 32, cells, poses, r).ok;
    }
    // positions inside a wall cell and on the ring (the renderer ignores the viewer's own cell)
    {
      const cells = R.randomCells(r, 16, 16, 0.4), map = R.loadMap(R.rleEncode(cells), 16, 16);
      const poses = Array.from({ length: QUICK ? 10 : 20 }, () => ({ x: r.int(0, 16 * 256 - 1), y: r.int(0, 16 * 256 - 1), a: r.int(0, 255) }));
      total[colw] += wallSweep(`colw ${colw}, poses anywhere (inside walls and on the outer ring too)`, colw, 16, 16, cells, poses, r).ok;
      void map;
    }
  }
  check(`at least 200 poses per column width equal the reference (colw 4: ${total[4]}, colw 2: ${total[2]})`, QUICK || (total[4] >= 200 && total[2] >= 200));
}

// ==================================================================================================================
console.log('\n4. Billboards against the reference column scaler');
{
  const r = rng(804);
  for (const colw of [4, 2]) {
    const mw = 20, mh = 20, cells = R.randomCells(r, mw, mh, 0.1), map = R.loadMap(R.rleEncode(cells), mw, mh);
    const sizes = [[8, 8, 1], [16, 16, 3], [24, 24, 2], [32, 32, 1], [16, 48, 2], [8, 13, 4], [32, 40, 1], [24, 12, 2]];
    const assets = sizes.map(([w, h, nf]) => R.randomAsset(r, w, h, 1, nf));
    const insts = [0, 1, 2, 3, 4, 5, 6, 7, 1, 1, 3, 0, 2, 4, 5, 6];
    const g = R.rayGame({ view: { colw, mw, mh, cells }, assets, insts });
    const m = R.bootIdle(g, 3);
    const model = new R.Model8({ view: { colw, mw, mh, cells }, assets, insts });
    let ok = 0, bad = 0, first = null, drawn = 0, partial = 0, edge = 0, behind = 0, outside = 0, clampF = 0, overl = 0;
    const N = QUICK ? 60 : 160;
    for (let k = 0; k < N; k++) {
      const pose = R.randomPose(r, map, mw, mh);
      const spread = r.pick([400, 900, 1600, 3000]);
      model.insts.forEach((s, i) => {
        const vis = r.chance(0.85);
        let x = pose.x + r.int(-spread, spread), y = pose.y + r.int(-spread, spread);
        if (r.chance(0.05)) x = r.int(mw * 256, 65535);                    // outside the map: not drawn
        else if (r.chance(0.08)) { x = mw * 256 + r.int(0, 700); y = pose.y + r.int(-700, 700); }   // just beyond the right edge
        else if (r.chance(0.05)) { y = mh * 256 + r.int(0, 700); x = pose.x + r.int(-700, 700); }   // just below the bottom edge
        x &= 0xFFFF; y = Math.max(0, y) & 0xFFFF;
        const f = r.chance(0.1) ? r.int(0, 255) : r.int(0, 3);
        Object.assign(s, { visible: vis, x, y, frame: f });
        const b = S.SPR_TAB + 8 * i;
        m.ram[b] = vis ? 1 : 0; R.wr16(m, b + 2, x); R.wr16(m, b + 4, y); m.ram[b + 6] = f;
      });
      const file = k & 1, gb = garbage(k + 99);
      m.ram.set(gb, file ? 0x6000 : 0x4000);
      const got = R.renderAt(m, S, pose, file);
      const exp = gb.slice(), cast = R.castFrame(map, pose, colw);
      R.drawWalls(exp, cast);
      const bb = R.drawBillboards(exp, cast, model.insts, model.assets, pose, mw, mh);
      let bbBad = 0;
      for (let i = 0; i < 16; i++) if (rd16(m, S.BB_TAB + 4 * i) !== bb[i].depth || rd16(m, S.BB_TAB + 4 * i + 2) !== bb[i].col) bbBad++;
      const d = R.diffCount(exp, got.bitmap);
      if (d === 0 && bbBad === 0) ok++; else { bad++; first ??= `scene ${k}: ${d} bytes, ${bbBad} BB_TAB entries`; }
      // statistics of what the scene exercised (from the reference)
      model.insts.forEach((s, i) => {
        if (!s.visible) return;
        const p = R.projectBB(s, model.assets[s.asset], pose, mw, mh);
        if (s.x > mw * 256 - 1) outside++;
        if (!p) { behind++; return; }
        if (bb[i].depth) { drawn++; if (p.L < 0 || p.L + p.wpx > 128) edge++; if (s.frame >= model.assets[s.asset].nf) clampF++; }
        let hid = 0, vis = 0;
        for (let j = 0; j < cast.N; j++) { const xc = j * colw + colw / 2; if (xc >= p.L && xc < p.L + p.wpx) { if (p.tx < cast.dist[j]) vis++; else hid++; } }
        if (hid && vis) partial++;
      });
      const shown = model.insts.map((s, i) => (bb[i].depth ? bb[i] : null)).filter(Boolean);
      for (let a = 0; a < shown.length; a++) for (let b = a + 1; b < shown.length; b++) if (Math.abs(shown[a].col - shown[b].col) < 12) overl++;
    }
    check(`colw ${colw}: ${ok}/${N} scenes of 16 instances (8 assets 8x8 .. 32x48) equal the reference and BB_TAB`, bad === 0,
      first ?? `${drawn} billboards drawn: ${partial} partly behind a wall, ${edge} cut by the view's edge, ${clampF} with the frame clamped; ${behind} culled (behind / too close / off the view), ${outside} outside the map; ${overl} overlapping pairs`);
    // outside the map but next to a hole in its ring (a map the compiler would refuse): the billboard is still not drawn
    {
      const holed = cells.slice(); for (let y = 7; y <= 11; y++) { holed[y * mw + mw - 1] = 0; holed[y * mw + mw - 2] = 0; holed[y * mw + mw - 3] = 0; }
      const g3 = R.rayGame({ view: { colw, mw, mh, cells: holed }, assets, insts }), m3 = R.bootIdle(g3, 3);
      const model3 = new R.Model8({ view: { colw, mw, mh, cells: holed }, assets, insts });
      let oOk = 0, oBad = 0, wouldShow = 0;
      for (let k = 0; k < 8; k++) {
        const pose = { x: (mw - 4) * 256 + 128, y: 9 * 256 - 200 + 50 * k, a: r.pick([10, 20, 245, 235, 0]) };
        model3.insts.forEach((s2, i) => { s2.visible = i === 4 || i === 6; m3.ram[S.SPR_TAB + 8 * i] = s2.visible ? 1 : 0; });
        for (const [i, dy] of [[4, 0], [6, 300]]) {
          const x = mw * 256 + r.int(1, 40), y = 9 * 256 + dy - 150 + 40 * k;
          Object.assign(model3.insts[i], { x, y, frame: 0 });
          const b = S.SPR_TAB + 8 * i; R.wr16(m3, b + 2, x); R.wr16(m3, b + 4, y); m3.ram[b + 6] = 0;
          const fake = { ...model3.insts[i], x: mw * 256 - 1 };       // (the same billboard moved just inside would show)
          if (R.projectBB(fake, model3.assets[fake.asset], pose, mw, mh)) wouldShow++;
        }
        const gb = garbage(k + 700), file = k & 1;
        m3.ram.set(gb, file ? 0x6000 : 0x4000);
        const got = R.renderAt(m3, S, pose, file), exp = gb.slice(), cast = R.castFrame(model3.map, pose, colw);
        R.drawWalls(exp, cast);
        const bb = R.drawBillboards(exp, cast, model3.insts, model3.assets, pose, mw, mh);
        let bbBad = 0; for (const i of [4, 6]) if (rd16(m3, S.BB_TAB + 4 * i) !== bb[i].depth) bbBad++;
        if (R.diffCount(exp, got.bitmap) === 0 && bbBad === 0) oOk++; else oBad++;
      }
      check(`colw ${colw}: billboards just outside the map (x = map_w * 256 + 1..40) next to a hole in its ring are not drawn`, oBad === 0 && wouldShow > 4, `${oOk} scenes, ${wouldShow} would be projected inside`);
    }
    // equal depths: pairs of instances at the same position (the draw order is the instance order), different assets overlapping
    let eqOk = 0, eqBad = 0, eqDrawn = 0;
    for (let k = 0; k < (QUICK ? 12 : 40); k++) {
      const pose = R.randomPose(r, map, mw, mh), cs = R.cosa8(pose.a), sn = R.sina8(pose.a);
      model.insts.forEach((s, i) => {
        const pair = i >> 1, d = 380 + 150 * pair, lat = (pair % 3 - 1) * 120;
        const x = (pose.x + ((d * cs - lat * sn) >> 8)) & 0xFFFF, y = Math.max(0, pose.y + ((d * sn + lat * cs) >> 8)), vis = i < 8;
        Object.assign(s, { visible: vis, x, y, frame: r.int(0, 2) });
        const b = S.SPR_TAB + 8 * i;
        m.ram[b] = vis ? 1 : 0; R.wr16(m, b + 2, x); R.wr16(m, b + 4, y); m.ram[b + 6] = s.frame;
      });
      const got = R.renderAt(m, S, pose, k & 1), exp = new Uint8Array(6144), cast = R.castFrame(map, pose, colw);
      exp.set(got.bitmap);                                               // (outside the window: whatever is there)
      R.drawWalls(exp, cast);
      const bb = R.drawBillboards(exp, cast, model.insts, model.assets, pose, mw, mh);
      eqDrawn += bb.filter((b) => b.depth).length;
      if (R.diffCount(exp, got.bitmap) === 0) eqOk++; else eqBad++;
    }
    check(`colw ${colw}: billboards at equal depth (4 pairs at one position each) are drawn in instance order`, eqBad === 0 && eqDrawn > (QUICK ? 30 : 100), `${eqOk} scenes, ${eqDrawn} drawn`);
    // the widest billboard first: a 48-row one 1.2 cells ahead is 111 pixels wide, the widest the size cap allows (56 columns at 2 px, 28 at 4 px:
    // the largest generated code; before the cap it was 166 pixels and covered every ray), then nearer ones
    // whose depth test reads the distances right after that code
    {
      const open = new Uint8Array(mw * mh); for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) open[y * mw + x] = x === 0 || y === 0 || x === mw - 1 || y === mh - 1 ? 1 + ((x * 3 + y) & 3) : 0;
      const g2 = R.rayGame({ view: { colw, mw, mh, cells: open }, assets, insts }), m2 = R.bootIdle(g2, 3);
      const model2 = new R.Model8({ view: { colw, mw, mh, cells: open }, assets, insts }), map2 = model2.map;
      let wOk = 0, wBad = 0, cols = 0;
      for (let k = 0; k < 6; k++) {
        const a = k * 43 & 255, pose = { x: 10 * 256 + 17 * k, y: 10 * 256 + 9 * k, a }, cs = R.cosa8(a), sn = R.sina8(a);
        const place = [[4, 250, 0], [1, 170, -60], [5, 140, 70], [0, 110, 10], [2, 190, 40]];   // [instance, depth, lateral] (instance 4: the 16 x 48 one)
        model2.insts.forEach((s2, i) => { s2.visible = false; m2.ram[S.SPR_TAB + 8 * i] = 0; });
        for (const [i, d, lat] of place) {
          const x = (pose.x + ((d * cs - lat * sn) >> 8)) & 0xFFFF, y = (pose.y + ((d * sn + lat * cs) >> 8)) & 0xFFFF;
          Object.assign(model2.insts[i], { visible: true, x, y, frame: 0 });
          const b = S.SPR_TAB + 8 * i; m2.ram[b] = 1; R.wr16(m2, b + 2, x); R.wr16(m2, b + 4, y); m2.ram[b + 6] = 0;
        }
        const gb = garbage(k + 500), file = k & 1;
        m2.ram.set(gb, file ? 0x6000 : 0x4000);
        const got = R.renderAt(m2, S, pose, file), exp = gb.slice(), cast = R.castFrame(map2, pose, colw);
        R.drawWalls(exp, cast);
        R.drawBillboards(exp, cast, model2.insts, model2.assets, pose, mw, mh);
        const p6 = R.projectBB(model2.insts[4], model2.assets[model2.insts[4].asset], pose, mw, mh);
        if (p6) cols = Math.max(cols, Math.min(128, p6.L + p6.wpx) - Math.max(0, p6.L));
        if (R.diffCount(exp, got.bitmap) === 0) wOk++; else wBad++;
      }
      check(`colw ${colw}: the widest billboard drawn first (${cols} pixels of 128 wide), nearer ones after it`, wBad === 0 && cols === 111, `${wOk} scenes`);
    }
    const q = N / 160;
    check(`colw ${colw}: the scenes exercised every case (drawn, partly hidden, at the edges, culled, outside the map, frame clamp, overlaps)`, drawn > 120 * q && partial > 20 * q && edge > 30 * q && behind > 300 * q && outside > 30 * q && clampF > 20 * q && overl > 10 * q);
  }
}

// ==================================================================================================================
// 4b. The projection's own outputs (B1, docs/ARCADE_BILLBOARDS_CONTRACT.md section 5): for every drawable billboard its record in RAY_BREC and its
// place in RAY_BLIST (R_BN entries, far to near, equal depths in instance order), besides the picture and BB_TAB; at the edges of the early
// behind-the-viewer reject (tx = 63 / 64 / 65 with the products at the threshold), off = 191 / 192, every power-of-two height and others.
console.log('\n4b. Billboard records and the draw list against the reference projection');
{
  const r = rng(806);
  /** The expected list [{ i, p }] (reference projection, sorted far to near, ties by instance) and the record bytes of each. */
  function expectList(m, insts, assets, pose, mw, mh) {
    const list = [];
    insts.forEach((s, i) => { if (s.visible) { const p = R.projectBB(s, assets[s.asset], pose, mw, mh); if (p) list.push({ i, p }); } });
    list.sort((u, v) => v.p.tx - u.p.tx || u.i - v.i);
    return list.map(({ i, p }) => {
      const s = insts[i], ast = S.AST + 16 * m.ram[S.SPR_TAB + 8 * i + 1], nf = m.ram[ast + 1], f = Math.min(s.frame, nf - 1);
      const frame = (rd16(m, ast + 2) + f * rd16(m, ast + 12)) & 0xFFFF, a = assets[s.asset];
      return { i, tx: p.tx, rec: [p.tx, p.L & 0xFFFF, p.wpx, p.hpx, p.hgt, p.col, frame, a.wb, a.h, p.ustep, p.vstep] };
    });
  }
  const recOf = (m, i) => { const b = S.RAY_BREC + 16 * i; return [rd16(m, b), rd16(m, b + 2), m.ram[b + 4], m.ram[b + 5], m.ram[b + 6], m.ram[b + 7], rd16(m, b + 8), m.ram[b + 10], m.ram[b + 11], rd16(m, b + 12), rd16(m, b + 14)]; };
  /** Render one pose with the instances placed; compare the picture, BB_TAB, R_BN, RAY_BLIST and the records.  Returns null (equal) or the first difference. */
  function probe(env, pose, k) {
    const { m, model, map, mw, mh } = env;
    model.insts.forEach((s, i) => { const b = S.SPR_TAB + 8 * i; m.ram[b] = s.visible ? 1 : 0; R.wr16(m, b + 2, s.x); R.wr16(m, b + 4, s.y); m.ram[b + 6] = s.frame; });
    const gb = garbage(k + 1300), file = k & 1;
    m.ram.set(gb, file ? 0x6000 : 0x4000);
    const got = R.renderAt(m, S, pose, file), exp = gb.slice(), cast = R.castFrame(map, pose, env.colw);
    R.drawWalls(exp, cast);
    const bb = R.drawBillboards(exp, cast, model.insts, model.assets, pose, mw, mh);
    const d = R.diffCount(exp, got.bitmap);
    if (d) return `${d} picture bytes`;
    for (let i = 0; i < 16; i++) if (rd16(m, S.BB_TAB + 4 * i) !== bb[i].depth || rd16(m, S.BB_TAB + 4 * i + 2) !== bb[i].col) return `BB_TAB ${i}`;
    const list = expectList(m, model.insts, model.assets, pose, mw, mh);
    if (m.ram[S.R_BN] !== list.length) return `R_BN ${m.ram[S.R_BN]}, expected ${list.length}`;
    for (let k2 = 0; k2 < list.length; k2++) {
      if (m.ram[S.RAY_BLIST + k2] !== list[k2].i) return `RAY_BLIST[${k2}] = ${m.ram[S.RAY_BLIST + k2]}, expected ${list[k2].i}`;
      const got2 = recOf(m, list[k2].i);
      if (got2.join() !== list[k2].rec.join()) return `record ${list[k2].i}: ${got2.join()} expected ${list[k2].rec.join()}`;
    }
    env.listed += list.length; env.drawn += bb.filter((b) => b.depth).length;
    return null;
  }
  for (const colw of [4, 2]) {
    // every power-of-two height 1..32 and two others (48, 13); 3 frames each (the frame clamp); 8 assets (MAX_ASSETS)
    const sizes = [[16, 1], [8, 2], [24, 4], [8, 8], [16, 16], [32, 32], [16, 48], [24, 13]];
    const assets = sizes.map(([w, h]) => R.randomAsset(r, w, h, 1, 3));
    const insts = [0, 1, 2, 3, 4, 5, 6, 7, 4, 4, 5, 3, 6, 4, 2, 7];
    const mw = 20, mh = 20, open = new Uint8Array(mw * mh);
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) open[y * mw + x] = x === 0 || y === 0 || x === mw - 1 || y === mh - 1 ? 1 + ((x + y) & 3) : (x % 6 === 3 && y % 7 === 3 ? 2 : 0);
    const g = R.rayGame({ view: { colw, mw, mh, cells: open }, assets, insts }), m = R.bootIdle(g, 3);
    const model = new R.Model8({ view: { colw, mw, mh, cells: open }, assets, insts });
    const env = { m, model, map: model.map, mw, mh, colw, listed: 0, drawn: 0 };
    // (1) random scenes: positions around the viewer (every direction: behind, beside, ahead), duplicated positions (equal depths), frames past the end
    let ok = 0, first = null, n = QUICK ? 40 : 120;
    for (let k = 0; k < n; k++) {
      const pose = R.randomPose(r, model.map, mw, mh), spread = r.pick([300, 800, 1500, 3000]);
      model.insts.forEach((s, i) => {
        const prev = model.insts[i - 1];
        let x = pose.x + r.int(-spread, spread), y = pose.y + r.int(-spread, spread);
        if (i && r.chance(0.2)) { x = prev.x; y = prev.y; }                          // the same depth as the previous instance
        Object.assign(s, { visible: r.chance(0.9), x: Math.max(0, Math.min(mw * 256 - 1, x)), y: Math.max(0, Math.min(mh * 256 - 1, y)), frame: r.int(0, 4) });
      });
      const e = probe(env, pose, k);
      if (e) first ??= `scene ${k}: ${e}`; else ok++;
    }
    check(`colw ${colw}: ${ok}/${n} random scenes (heights 1, 2, 4, 8, 16, 32 and 48, 13; equal depths): the picture, BB_TAB, R_BN, RAY_BLIST and every drawable record equal the reference`,
      ok === n && env.listed > n * 2, first ?? `${env.listed} records checked, ${env.drawn} billboards drawn`);
    // (2) the edges, one instance at a time (instance 4: 16 x 16), the others hidden; the cast position at cell (5, 10).  [angle, dx, dy, drawable]
    //   a = 2: cs = 256, sn = 13; a = 62: cs = 13, sn = 256; a = 0: cs = 256, sn = 0; a = 32: cs = sn = 181.
    // (2026-11-27, near billboards: tx 1..63 was "not drawn" and is now projected at 64, so those rows are drawable while the offset stays below
    // 192; the rows with tx <= 0 stay not drawn.  New rows: tx = 0 and 1 on every path of the early rejects.)
    const EDGES = [
      [2, 64, -10, true], [2, 63, -10, true], [2, 65, -10, true], [2, 64, -20, true], [2, 65, -20, true], [2, 66, -20, true],       // s2 = 1: P1 = 63 / 64 / 65; P2 = 0 / 1
      [2, 64, 10, true], [2, 63, 10, true], [2, 64, 0, true], [2, 63, 0, true],                                                    // s2 = 0
      [62, -10, 64, true], [62, -20, 64, true], [62, -20, 65, true], [62, 0, 63, true], [62, -10, 63, true],                         // s1 = 1, s2 = 0: tx = P2 - P1
      [0, 64, -1, true], [0, 63, -1, true], [0, 64, 1, true], [0, -64, -1, false], [0, -1, 0, false], [0, 0, -1, false],            // sn = 0
      [32, 91, -1, true], [32, 90, -1, true], [32, 91, -2, true], [32, 92, -2, true], [32, -100, -100, false], [32, 100, -91, false], [32, 182, -91, false], [32, 60, 60, true],   // P1, P2 near 64; P1 = P2 = 42 (tx 84)
      [2, -100, -100, false], [2, -100, 5, false], [130, 100, 100, false], [130, -64, 10, true], [130, -63, 10, true], [194, -10, -64, true], [194, -10, -63, true],
      [0, 600, 1037, true], [0, 600, 1038, false], [0, 600, -1037, true], [0, 600, -1038, false],                                  // off = 191 / 192 (q = 346)
      [0, 600, 1383, false], [0, 600, 1384, false], [0, 64, 34, true], [0, 64, -34, true], [0, 64, 110, true], [0, 64, 111, false], // off 255 / 256; off 190 / 192 at tx = 64 (q = 37)
      // near: q = mulP(64) = 37 for every tx 1..64
      [0, 1, 0, true], [0, 2, 0, true], [0, 1, 110, true], [0, 1, 111, false], [0, 1, -110, true], [0, 1, -111, false], [0, 63, 110, true], [0, 63, 111, false],
      [0, 0, 0, false], [0, 0, 1, false], [0, 0, 28, false], [0, 0, -28, false], [0, -1, 28, false], [0, -63, 0, false],             // tx = 0 and behind
      [32, 0, 0, false], [32, 1, 0, false], [32, 2, 0, true], [32, 1, -1, false], [32, 10, -10, false], [32, -1, 1, false],          // products flooring to 0 / cancelling
      [62, -1, 1, true], [62, -20, 1, false], [62, -20, 2, true], [62, -1, 0, false], [62, -20, 0, false],                          // s1 = 1: P2 = 0 (the early reject), 1 with P1 = 0 or 1
    ];
    let eOk = 0, eFirst = null, eDrawable = 0;
    EDGES.forEach(([a, dx, dy, drawable], k) => {
      const pose = { x: 5 * 256 + 100, y: 10 * 256 + 60, a }, cp = R.castPos(pose);
      model.insts.forEach((s, i) => { Object.assign(s, { visible: i === 4, x: cp.x + dx, y: cp.y + dy, frame: 0 }); });
      const p = R.projectBB(model.insts[4], model.assets[model.insts[4].asset], pose, mw, mh);
      if (!!p !== drawable) { eFirst ??= `edge ${k} (a ${a}, dx ${dx}, dy ${dy}): the reference says ${p ? 'drawable' : 'not drawable'} (tx ${p?.tx})`; return; }
      if (p) eDrawable++;
      const e = probe(env, pose, 500 + k);
      if (e) eFirst ??= `edge ${k} (a ${a}, dx ${dx}, dy ${dy}): ${e}`; else eOk++;
    });
    check(`colw ${colw}: ${eOk}/${EDGES.length} edge scenes (tx = 63 / 64 / 65 with P1 or P2 at 63 / 64, both signs; off = 191 / 192; behind the viewer) equal the reference, ${eDrawable} of them drawable`,
      eOk === EDGES.length, eFirst ?? '');
    // (3) equal depths and the insertion: 16 instances at 4 depths, each depth in a scattered instance order, all in view
    let tOk = 0, tFirst = null;
    for (let k = 0; k < (QUICK ? 6 : 16); k++) {
      const a = r.int(0, 255), pose = { x: 11 * 256 + 128, y: 12 * 256 + 128, a }, cs = R.cosa8(a), sn = R.sina8(a), cp = R.castPos(pose);
      const order = Array.from({ length: 16 }, (_, i) => i).sort(() => r.int(-1, 1));
      model.insts.forEach((s, i) => {
        const d = [900, 1300, 900, 1700][order[i] & 3], lat = ((order[i] >> 2) - 1.5) * 60;   // (far: 16 drawn billboards stay well inside the step cap of renderAt)
        Object.assign(s, { visible: true, x: (cp.x + ((d * cs - lat * sn) >> 8)) & 0xFFFF, y: (cp.y + ((d * sn + lat * cs) >> 8)) & 0xFFFF, frame: 0 });
      });
      const e = probe(env, pose, 900 + k);
      if (e) tFirst ??= `scene ${k}: ${e}`; else tOk++;
    }
    check(`colw ${colw}: 16 instances at a few depths in scattered order: the list is far to near, equal depths in instance order (${tOk} scenes)`, tFirst === null, tFirst ?? '');

    // ---- 4c. near billboards (contract section 3, "Near billboards"): 1 <= tx <= 63 is drawn as if at depth 64; tx <= 0 is not drawn -----------
    /** Place instances ([[i, x, y, frame]], the others hidden). */
    const only = (list) => { model.insts.forEach((s) => { s.visible = false; }); for (const [i, x, y, frame = 0] of list) Object.assign(model.insts[i], { visible: true, x: x & 0xFFFF, y: y & 0xFFFF, frame }); };
    /** Render the placed instances on the machine alone (no reference): { win: the 6,144 bytes, bb: BB_TAB's 64 bytes, n: R_BN }. */
    const shot = (pose, k) => {
      model.insts.forEach((s, i) => { const b = S.SPR_TAB + 8 * i; m.ram[b] = s.visible ? 1 : 0; R.wr16(m, b + 2, s.x); R.wr16(m, b + 4, s.y); m.ram[b + 6] = s.frame; });
      m.ram.set(garbage(k + 2100), k & 1 ? 0x6000 : 0x4000);
      const got = R.renderAt(m, S, pose, k & 1);
      return { win: got.bitmap.slice(), bb: Array.from(m.ram.slice(S.BB_TAB, S.BB_TAB + 64)), n: m.ram[S.R_BN] };
    };
    const bbOf = (s, i) => [s.bb[4 * i] | (s.bb[4 * i + 1] << 8), s.bb[4 * i + 2] | (s.bb[4 * i + 3] << 8)];
    const same = (a, b) => R.diffCount(a.win, b.win) === 0 && a.bb.join() === b.bb.join();
    const NEAR = [1, 2, 3, 5, 8, 13, 16, 24, 31, 32, 33, 47, 48, 55, 56, 62, 63];
    const base = { x: 5 * 256 + 100, y: 10 * 256 + 60 };
    // (a) on the machine itself, no reference: facing east (tx = dx, ty = dy exactly), the picture and BB_TAB at depth 1..63 equal the ones at depth 64
    {
      const pose = { ...base, a: 0 };
      const LAT = QUICK ? [0, 28, -40, 52, -69, 110, 111] : [0, 1, -1, 16, -16, 28, -28, 40, -40, 52, -52, 69, -69, 100, 110, -110, 111, -111, 200];
      let n = 0, drawn = 0, first = null, centred = 0, centredAll = 0, k = 0;
      for (const [i, name] of [[4, '16 x 16'], [5, '32 x 32'], [3, '8 x 8']]) for (const lat of LAT) {
        only([[i, pose.x + 64, pose.y + lat, 1]]);
        const at64 = shot(pose, k), walls = (only([]), shot(pose, k));
        for (const d of (QUICK ? [1, 5, 32, 63] : NEAR)) {
          only([[i, pose.x + d, pose.y + lat, 1]]);
          const g = shot(pose, k); n++;
          if (!same(g, at64)) first ??= `${name} depth ${d} lateral ${lat}: differs from depth 64 (BB_TAB ${bbOf(g, i)} / ${bbOf(at64, i)}, ${R.diffCount(g.win, at64.win)} bytes)`;
          const [dp, col] = bbOf(g, i);
          if (col !== 0xFFFF) { drawn++; if (dp !== 64 || R.diffCount(g.win, walls.win) === 0) first ??= `${name} depth ${d} lateral ${lat}: BB_TAB ${dp},${col}`; }
          if (Math.abs(lat) <= 40) { centredAll++; if (col !== 0xFFFF) centred++; }
        }
        k++;
      }
      check(`colw ${colw}: near billboards, on the machine alone: at every depth 1..63 the picture and BB_TAB equal those at depth 64 (8 x 8, 16 x 16, 32 x 32; ${n} renders, ${drawn} drawn); every one within 40 of the middle is drawn, DEPTH 64`,
        first === null && centred === centredAll && centredAll > 20 && drawn > n / 3, first ?? `${centred} of ${centredAll} within 40 drawn`);
    }
    // (a2) the size cap (contract section 3, "The size cap"), on the machine alone: facing east at the middle, the picture at every depth up to 383 is
    // the one at depth 64 (hgt held at 32: a 32 x 32 billboard is 64 rows, window rows 16..79); farther away it is smaller.
    {
      const pose = { ...base, a: 0 }, k = 3;
      const walls = (only([]), shot(pose, k));
      const span = (s) => { const rows = []; for (let y = 0; y < 96; y++) for (let x = 0; x < 16; x++) { const adr = R.rowAddr(R.VIEW.Y0 + y) + R.VIEW.X0 + x; if (s.win[adr] !== walls.win[adr]) { rows.push(y); break; } } return rows.length ? [rows[0], rows[rows.length - 1]] : [-1, -1]; };
      only([[5, pose.x + 64, pose.y]]);
      const at64 = shot(pose, k), [t64, b64] = span(at64);
      let first = null, n = 0;
      for (const d of [65, 100, 200, 255, 264, 300, 375, 383]) { only([[5, pose.x + d, pose.y]]); const g = shot(pose, k); n++; if (R.diffCount(g.win, at64.win)) first ??= `depth ${d}: ${R.diffCount(g.win, at64.win)} bytes differ from depth 64`; if (bbOf(g, 5)[0] !== d) first ??= `depth ${d}: DEPTH ${bbOf(g, 5)[0]}`; }
      only([[5, pose.x + 600, pose.y]]);
      const far = shot(pose, k), [tf, bf] = span(far);
      check(`colw ${colw}: the size cap on the machine alone: a 32 x 32 billboard at depth 65..383 draws as at depth 64 (window rows ${t64}..${b64}), DEPTH the true one; at 600 it is smaller (rows ${tf}..${bf})`,
        first === null && n === 8 && t64 >= 16 && b64 <= 79 && b64 >= 72 && bf - tf < b64 - t64 && bf < b64, first ?? '');
    }
    // (b) every direction against the reference: the instance placed at about (depth, lateral) of the camera frame, depths -70..70
    {
      const ANG = QUICK ? [2, 32, 62, 130, 230] : [0, 2, 17, 32, 45, 62, 64, 96, 128, 130, 160, 194, 230, 255];
      let n = 0, ok2 = 0, first = null, near = 0, nearDrawn = 0, notIn = 0, k = 0;
      for (const a of ANG) for (const d of [-70, -63, -20, -2, 0, 2, 3, 9, 20, 33, 48, 62, 63, 64, 65, 70]) for (const lat of [0, 23, -23, 45, -45, 120]) {
        if (QUICK && (k++ % 3)) continue;
        const pose = { ...base, a }, cp = R.castPos(pose), cs = R.cosa8(a), sn = R.sina8(a);
        const i = [4, 5, 3][n % 3];
        only([[i, cp.x + Math.round((d * cs - lat * sn) / 256), cp.y + Math.round((d * sn + lat * cs) / 256), n % 3]]);
        const p = R.projectBB(model.insts[i], model.assets[model.insts[i].asset], pose, mw, mh);
        const tx = R.tmul(model.insts[i].x - cp.x, cs) + R.tmul(model.insts[i].y - cp.y, sn);
        if (tx <= 0) { notIn++; if (p) first ??= `a ${a} d ${d} lat ${lat}: the reference draws tx ${tx}`; }
        if (tx >= 1 && tx <= 63) { near++; if (p) nearDrawn++; }
        const e = probe(env, pose, n); n++;
        if (e) first ??= `a ${a} depth ${d} lateral ${lat} (tx ${tx}): ${e}`; else ok2++;
      }
      check(`colw ${colw}: near and just-behind billboards at ${ANG.length} angles equal the reference (${ok2}/${n}; ${near} with tx 1..63, ${nearDrawn} of them drawable; ${notIn} with tx <= 0, none drawable)`,
        first === null && near > (QUICK ? 40 : 300) && nearDrawn > (QUICK ? 30 : 250) && notIn > (QUICK ? 30 : 250), first ?? '');
    }
    // (c) several at once: near, far and behind mixed
    {
      let n = QUICK ? 15 : 60, ok2 = 0, first = null;
      for (let k = 0; k < n; k++) {
        const pose = R.randomPose(r, model.map, mw, mh), cp = R.castPos(pose), spread = r.pick([40, 70, 100, 160]);
        model.insts.forEach((s) => Object.assign(s, { visible: r.chance(0.8), x: Math.max(0, cp.x + r.int(-spread, spread)), y: Math.max(0, cp.y + r.int(-spread, spread)), frame: r.int(0, 3) }));
        const e = probe(env, pose, 2000 + k);
        if (e) first ??= `scene ${k}: ${e}`; else ok2++;
      }
      check(`colw ${colw}: ${ok2}/${n} scenes of 16 instances around the viewer (within 160): equal the reference`, ok2 === n, first ?? '');
    }
    // (d) behind the viewer, and on it: still not drawn (the window is the walls alone)
    {
      const pose = { ...base, a: 0 };
      only([]); const walls = shot(pose, 7);
      let first = null, n = 0;
      for (const d of [0, -1, -2, -32, -63, -64, -65, -600]) for (const lat of [0, 10, -10, 64]) {
        only([[4, pose.x + d, pose.y + lat], [5, pose.x + d, pose.y + lat]]);
        const g = shot(pose, 7); n++;
        if (g.n !== 0 || R.diffCount(g.win, walls.win) !== 0 || bbOf(g, 4).join() !== '0,65535' || bbOf(g, 5).join() !== '0,65535') first ??= `depth ${d} lateral ${lat}: R_BN ${g.n}, BB_TAB ${bbOf(g, 4)} / ${bbOf(g, 5)}`;
      }
      check(`colw ${colw}: a billboard behind the viewer, beside it exactly, or on it (tx <= 0) is not drawn (${n} places)`, first === null, first ?? '');
    }
    // (e) the wall test uses the TRUE depth: the viewer 40 from the face of the pillar at cell (9, 10); a billboard in front of the face is drawn
    // (although its projection depth 64 is farther than the wall), one past the face is hidden; at exactly the wall's distance the wall wins
    {
      const pose = { x: 9 * 256 - 40, y: 10 * 256 + 128, a: 0 }, cast = R.castFrame(model.map, pose, colw);
      const W = cast.dist[cast.N >> 1];
      only([]); const walls = shot(pose, 3);
      let first = Math.max(...cast.dist) < 64 && Math.min(...cast.dist) === 40 && W === 40 ? null : `the wall distances are ${Math.min(...cast.dist)}..${Math.max(...cast.dist)}`;
      for (const [d, vis] of [[1, true], [20, true], [39, true], [40, false], [41, false], [50, false], [63, false]]) {
        only([[4, pose.x + d, pose.y]]);
        const e = probe(env, pose, 3000 + d); if (e) first ??= `depth ${d}: ${e}`;
        const g = shot(pose, 3);
        if ((bbOf(g, 4)[1] !== 0xFFFF) !== vis || (R.diffCount(g.win, walls.win) !== 0) !== vis || (vis && bbOf(g, 4)[0] !== 64)) first ??= `depth ${d}: BB_TAB ${bbOf(g, 4)}, expected ${vis ? 'drawn' : 'hidden'}`;
      }
      check(`colw ${colw}: 40 from a wall, near billboards in front of it are drawn (DEPTH 64), at or past its distance they are hidden`, first === null, first ?? '');
    }
    // (f) the draw order among near billboards is the TRUE depth (DEPTH() reads 64 for all): the nearer one is on top whatever the instance order
    {
      const pose = { ...base, a: 0 };
      let first = null;
      const pics = [];
      for (const [d4, d5, order] of [[50, 20, [4, 5]], [20, 50, [5, 4]], [63, 62, [4, 5]], [62, 63, [5, 4]], [30, 30, [4, 5]], [64, 10, [4, 5]], [10, 64, [5, 4]], [65, 64, [4, 5]]]) {
        only([[4, pose.x + d4, pose.y + 3], [5, pose.x + d5, pose.y - 3, 1]]);
        const e = probe(env, pose, 3100); if (e) first ??= `depths ${d4} / ${d5}: ${e}`;
        const g = shot(pose, 3);
        const got = [m.ram[S.RAY_BLIST], m.ram[S.RAY_BLIST + 1]];
        if (got.join() !== order.join()) first ??= `depths ${d4} / ${d5}: draw order ${got}, expected ${order}`;
        if (bbOf(g, 4)[0] !== Math.max(64, d4) || bbOf(g, 5)[0] !== Math.max(64, d5)) first ??= `depths ${d4} / ${d5}: DEPTH ${bbOf(g, 4)[0]} / ${bbOf(g, 5)[0]}`;
        pics.push(g.win);
      }
      check(`colw ${colw}: near billboards are drawn far to near by their true depth (equal: instance order), and each reports DEPTH max(depth, 64)`,
        first === null && R.diffCount(pics[0], pics[1]) > 0, first ?? '');
    }
  }
}

// ==================================================================================================================
console.log('\n5. Whole games: the picture after every refresh');
{
  const r = rng(805);
  for (const [colw, div, mw, mh] of [[4, 3, 16, 16], [2, 5, 24, 20], [4, 1, 32, 32], [2, 2, 12, 12]]) {
    const cells = R.randomCells(r, mw, mh, 0.15), map = R.loadMap(R.rleEncode(cells), mw, mh);
    const assets = [R.randomAsset(r, 16, 16, 1, 4), R.randomAsset(r, 32, 32, 1, 2), R.randomAsset(r, 8, 8, 1, 1)];
    const insts = [0, 0, 1, 2, 0];
    const tiles = randomTiles(r, 6);
    const nt = QUICK ? 14 : 30;
    let pose = R.randomPose(r, map, mw, mh);
    const script = Array.from({ length: nt }, (_, k) => {
      const t = [];
      pose = { x: pose.x + r.int(-90, 90), y: pose.y + r.int(-90, 90), a: (pose.a + r.int(-9, 9)) & 255 };
      t.push(op.view(pose.x, pose.y, pose.a + (r.chance(0.2) ? 256 * r.int(1, 3) : 0)));
      insts.forEach((_, i) => {
        if (r.chance(0.1)) t.push(op.hide(i));
        else if (r.chance(0.5)) t.push(op.showf(i, pose.x + r.int(-1200, 1200), pose.y + r.int(-1200, 1200), r.int(0, 4)));
        else t.push(op.show(i, pose.x + r.int(-1200, 1200), pose.y + r.int(-1200, 1200)));
      });
      if (k % 4 === 1) t.push(op.setwall(r.int(0, mw * 256), r.int(0, mh * 256), r.int(0, 4)));
      if (k % 3 === 0) t.push(op.at(r.pick([0, 2, 20, 23, 8]), r.int(0, 28)), op.prints('HUD ' + k));    // row 8: inside the window's rows (masked)
      if (k % 5 === 2) t.push(op.tile(r.int(0, 5), r.int(0, 23), r.int(0, 31)));
      if (k % 2 === 1) t.push(op.at(r.pick([6, 17]), r.int(8, 18)), op.prints('IN' + k), op.tile(r.int(0, 5), r.pick([6, 11, 12, 17]), r.int(8, 23)));   // into the window (masked)
      t.push(op.bbtab(r.int(0, 4)), op.wall(r.int(-300, mw * 256 + 300), r.int(-300, mh * 256 + 300)), op.hit(r.int(0, 4), r.int(0, 4)));
      return t;
    });
    const spec = { div, view: { colw, mw, mh, cells, top: 0x41 | (r.int(0, 7) << 3), bottom: 0x47 }, assets, insts, tiles, script };
    const g = R.rayGame(spec);
    const st = R.observe8(g, nt * Math.max(div, colw === 2 ? 5 : 3) + 6, { script, pixels: true });
    const logOk = st.gameLog.length >= st.modelLog.length && st.gameLog.length <= st.modelLog.length + 4 && st.modelLog.every((v, i) => (v & 0xFFFF) === st.gameLog[i]);   // (the last tick may have logged before its flip request)
    check(`colw ${colw}, frame_div ${div}, ${mw} x ${mh}: the shown file equals the model after every refresh (${st.ok} refreshes), the TSRun colours too, never written while shown`,
      st.bad === 0 && st.ok > nt && st.writeViolations === 0 && st.pixelBad === 0 && st.canary === 0x5AA5, st.firstBad ? JSON.stringify(st.firstBad) : `${st.ticks} ticks`);
    check(`colw ${colw}, frame_div ${div}: BB_TAB (previous tick's draw), WALL and HIT read by the game equal the model`, logOk && st.modelLog.length >= 4 * Math.min(nt, st.ticks) && st.ticks >= 6, `${st.modelLog.length} values, ${st.ticks} ticks`);
  }
}

finish('runtime v4, pictures and boot');
