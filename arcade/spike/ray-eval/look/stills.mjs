#!/usr/bin/env node
"use strict";
// stills.mjs -- PNG pictures (3x, Spectrum colours) of frame sets; no external image tools (PNG written with zlib).
//   node stills.mjs [--out DIR] [--strip N] a.frames.json b.frames.json ...
// Writes into DIR (build/stills):
//   <name>_<still>.png   each still of each set, 384 x 288
//   sheet.png            one row per set, one column per still, labelled
//   strip.png            8 consecutive WIN walk frames from frame N (default 25 % of the walk), one row per set (2x)
// The labels name the looks: these pictures are NOT blind (use ab-page.mjs for the blind comparison).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { BUILD, ROOT, W, H, PALETTE, loadWalk, readFrameSet, png, scale } from './lib.mjs';

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const out = resolve(opt('--out', join(BUILD, 'stills')));
const walk = loadWalk();
const strip = Number(opt('--strip', Math.floor(walk.walks.win.length / 4)));
if (!args.length) { console.error('usage: node stills.mjs [--out DIR] [--strip N] a.frames.json ...'); process.exit(2); }
const sets = args.map((f) => readFrameSet(resolve(f), walk));
mkdirSync(out, { recursive: true });

const FONT = readFileSync(join(ROOT, 'tsrun/roms/ts2068-0.rom')).subarray(0x3D00, 0x4000);        // the ROM's 8 x 8 character set from space
const PAL = [...PALETTE, [0x60, 0x60, 0x60]];          // entry 16: the sheet background
const BG = 16;
function text(img, w, x, y, s, k = 2) {
  [...s].forEach((ch, n) => {
    const g = (ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) < 127 ? ch.charCodeAt(0) : 63) - 32;
    for (let r = 0; r < 8; r++) for (let b = 0; b < 8; b++) if (FONT[g * 8 + r] & (0x80 >> b))
      for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) { const px = x + (n * 8 + b) * k + dx, py = y + (r * k) + dy; if (px < w) img[py * w + px] = 15; }
  });
}
/** rows: [{ label, frames: [] }], heads: column labels; each frame scaled k. */
function sheet(rows, heads, k) {
  const gap = 8, cw = W * k, ch = H * k, lab = 20;
  const gw = gap + heads.length * (cw + gap), gh = lab + rows.length * (ch + lab + gap);
  const img = new Uint8Array(gw * gh).fill(BG);
  heads.forEach((h, c) => text(img, gw, gap + c * (cw + gap), 2, h));
  rows.forEach((row, r) => {
    const y = lab + r * (ch + lab + gap);
    text(img, gw, gap, y + 2, row.label);
    row.frames.forEach((f, c) => { const s = scale(f, W, H, k), x = gap + c * (cw + gap); for (let yy = 0; yy < ch; yy++) img.set(s.subarray(yy * cw, (yy + 1) * cw), (y + lab + yy) * gw + x); });
  });
  return png(img, gw, gh, PAL);
}

for (const set of sets) for (const s of set.stills) writeFileSync(join(out, `${set.name}_${s.name}.png`), png(scale(s.frame, W, H, 3), W * 3, H * 3));
writeFileSync(join(out, 'sheet.png'), sheet(sets.map((s) => ({ label: s.name, frames: s.stills.map((x) => x.frame) })), sets[0].stills.map((x) => x.name), 3));
writeFileSync(join(out, 'strip.png'), sheet(sets.map((s) => ({ label: s.name, frames: s.walks.win.slice(strip, strip + 8) })),
  Array.from({ length: 8 }, (_, i) => `f${strip + i}`), 2));
console.log(`${out}: ${sets.length * sets[0].stills.length} stills, sheet.png, strip.png`);
