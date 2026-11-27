#!/usr/bin/env node
"use strict";
// pictures.mjs -- L1's frame sets, swim figures, stills sheet, billboard still and blind A/B page.  Run check.mjs first (the billboard still
// uses its trees: the real Z80 copies).
//   node arcade/spike/ray-eval/l1/pictures.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { windowColours, png, W, H, loadWalk } from '../look/lib.mjs';
import { drawWalls, PAT } from '../../../../src/tools/raycast-ref.js';
import { CANDS, NEW, bandAttrs } from './bands.mjs';
import { makeSets, swimTable, stills, abPage } from './pictures-lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const BUILD = join(HERE, 'build');
const names = ['v4', ...NEW];
const looks = Object.fromEntries(names.map((name) => [name, ({ geo }) => { const b = new Uint8Array(6144); drawWalls(b, geo.cast, PAT); return windowColours(b, bandAttrs(CANDS[name])); }]));
const files = makeSets(BUILD, looks);
// the v4 table through the band path must be the E0 look tools' v4 picture
const { LOOKS } = await import('../look/looks.mjs');
const { geometry, viewAttrs, stillPoses } = await import('../look/lib.mjs');
const walk = loadWalk();
for (const p of stillPoses(walk)) {
  const geo = geometry(p.map, p, 4), a = looks.v4({ geo }), b = LOOKS.v4.frame({ geo, attrs: viewAttrs(walk.attrs) });
  if (a.some((v, i) => v !== b[i])) throw new Error('the v4 table does not give the v4 picture');
}
const sw = swimTable(files);
const dir = stills(BUILD, files);
writeFileSync(join(BUILD, 'swim.json'), JSON.stringify(sw, null, 1));
abPage(join(BUILD, 'ab-l1.html'), files, 7311, 2);

// ---- billboard stills on the real copies: a wraith 5 cells and 1 cell ahead in the corridor (the stage 0 poses) -------------------
const sheet = [];
for (const name of names) {
  const root = join(BUILD, 'trees', name === 'v4' ? 'base' : name), load = (p) => import(pathToFileURL(join(root, p)).href);
  const run = await load('arcade/spike/ray-eval/look/vaults-run.mjs'), R = await load('arcade/tests/m8-common.mjs');
  const { WIN_RUNS } = await load('tests/arcade-m8-vaults-script.mjs');
  const { m, S } = run.record(WIN_RUNS, { stopAfter: 39 });
  const row = [];
  for (const cells of [5, 2, 1]) {
    for (let i = 0; i < 16; i++) m.ram[S.SPR_TAB + 8 * i] = 0;
    const e = S.SPR_TAB + 8 * 1, x = 2944 + cells * 256, y = 7040;               // instance 1: wr(0)
    m.ram[e] = 1; R.wr16(m, e + 2, x); R.wr16(m, e + 4, y); m.ram[e + 6] = 0;
    m.ram.set(walk.walks.win[0].map, S.MAP_RAM);
    // the compiled game booted with v4's two attributes or the copy's table; file 0 as the machine holds it
    if (name !== 'v4') R.callRoutine(m, S.vm_attr_view, { a: 0 }); else R.callRoutine(m, S.vm_attr_view, { a: 0 });
    const got = R.renderAt(m, S, { x: 2944, y: 7040, a: 0 }, 0);
    row.push(windowColours(got.bitmap, got.attrs));
  }
  sheet.push({ name, frames: row });
  console.log(`billboard still: ${name}`);
}
const k = 3, gap = 8, gw = gap + 3 * (W * k + gap), gh = gap + sheet.length * (H * k + gap);
const img = new Uint8Array(gw * gh).fill(7);
sheet.forEach((r, j) => r.frames.forEach((f, c) => {
  for (let y = 0; y < H * k; y++) for (let x = 0; x < W * k; x++) img[(gap + j * (H * k + gap) + y) * gw + gap + c * (W * k + gap) + x] = f[Math.floor(y / k) * W + Math.floor(x / k)];
}));
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'billboards.png'), png(img, gw, gh));
console.log(`${join(dir, 'billboards.png')}: rows ${names.join(', ')}; columns wraith 5, 2 and 1 cells ahead`);
