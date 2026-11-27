#!/usr/bin/env node
"use strict";
// vaults-compare.mjs -- the unchanged compiled Vaults (compiled against each runtime) on the full v4 build and on a cut tree's build, the win, lose and
// idle runs of ../watch-lib.mjs, compared at every tick's flip request: the finished hidden screen (6,912 bytes), the game variables + BB_TAB, the map.
//   node arcade/spike/ray-eval/mem/m1/vaults-compare.mjs <stage> [--stills]
// Build arcade/build/v4 and the stage's tree first (run-checks.mjs does).  --stills writes title-full-vs-stage<n>.png here.
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { watch, RUNS, ROOT } from '../watch-lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const stage = Number(process.argv[2]);
const cutDir = join(ROOT, `arcade/build/ray-eval-m1/stage-${stage}/arcade/build/v4`);

let bad = 0, still = null;
for (const name of Object.keys(RUNS)) {
  const a = watch(name, { keepScreens: true }), b = watch(name, { runtimeDir: cutDir, keepScreens: true });
  let ray = 0, rayDiff = 0, off = 0, offDiff = 0, stateDiff = 0, mapDiff = 0, modeDiff = 0, bmpMax = 0, attrBytes = 0;
  const rows = new Set(), cols = new Set();
  let firstRayDiff = null;
  for (let t = 0; t < a.ticks.length; t++) {
    const x = a.ticks[t], y = b.ticks[t];
    if (x.ray !== y.ray) modeDiff++;
    if (x.state !== y.state) stateDiff++;
    if (x.map !== y.map) mapDiff++;
    let n = 0;
    for (let i = 0; i < 0x1B00; i++) if (x.screen[i] !== y.screen[i]) {
      n++;
      if (!x.ray) {
        if (i >= 0x1800) attrBytes++;
        else { rows.add(((i >> 5) & 7) | ((i >> 8) & 0x18)); cols.add(i & 31); }
      }
    }
    if (x.ray) { ray++; if (n) { rayDiff++; firstRayDiff ??= `tick ${t + 1}: ${n} bytes`; } }
    else { off++; if (n) { offDiff++; if (n > bmpMax) { bmpMax = n; if (!still) still = { full: x.screen, cut: y.screen, run: name, tick: t + 1 }; } } }
  }
  const mm = (s) => (s.size ? `${Math.min(...s)}..${Math.max(...s)}` : '-');
  console.log(`${name}: ${a.ticks.length} ticks on both; view on ${ray}: screens differing ${rayDiff}${firstRayDiff ? ' (' + firstRayDiff + ')' : ''}; view off ${off}: screens differing ${offDiff} (at most ${bmpMax} bytes, cell rows ${mm(rows)}, cell columns ${mm(cols)}, attribute bytes ${attrBytes}); ticks with a different view mode ${modeDiff}, game variables / BB_TAB ${stateDiff}, map ${mapDiff}; stack min full $${a.spMin.toString(16)}, cut $${b.spMin.toString(16)}`);
  if (rayDiff || modeDiff || stateDiff || mapDiff || attrBytes) bad++;
}
console.log(bad ? 'DIFFERENCES outside the view-off bitmaps' : 'view-on screens, view mode, game variables, BB_TAB, map and every view-off attribute are identical on every tick');

if (process.argv.includes('--stills')) {
  // the title tick with the 2D sprites, full left, cut right, scaled 2x
  const full = watch('idle', { keepScreens: true }), cut = watch('idle', { runtimeDir: cutDir, keepScreens: true });
  const k = 60;                                  // tick 61 of the idle run: the title, its text complete
  const W = (256 * 2 + 8) * 2, H = 192 * 2, rgb = Buffer.alloc((W * 3 + 1) * H, 0x80);
  for (let y = 0; y < H; y++) rgb[y * (W * 3 + 1)] = 0;
  const put = (screen, x0) => {
    for (let y = 0; y < 192; y++) for (let x = 0; x < 256; x++) {
      const bm = ((y & 0xC0) << 5) | ((y & 7) << 8) | ((y & 0x38) << 2) | (x >> 3);
      const at = screen[0x1800 + (y >> 3) * 32 + (x >> 3)];
      const c = screen[bm] & (0x80 >> (x & 7)) ? at & 7 : (at >> 3) & 7, v = at & 0x40 ? 255 : 205;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const p = (y * 2 + dy) * (W * 3 + 1) + 1 + (x0 + x * 2 + dx) * 3;
        rgb[p] = c & 2 ? v : 0; rgb[p + 1] = c & 4 ? v : 0; rgb[p + 2] = c & 1 ? v : 0;
      }
    }
  };
  put(full.ticks[k].screen, 0); put(cut.ticks[k].screen, 256 * 2 + 16);
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xFFFFFFFF; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2;
  const file = join(HERE, `title-full-vs-stage${stage}.png`);
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(rgb)), chunk('IEND', Buffer.alloc(0))]));
  console.log(file);
}
