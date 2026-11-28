#!/usr/bin/env node
"use strict";
// verify-v4.mjs -- CONTRACT section 6: for every frame of both walks and every still pose, the window the JS reference draws must equal the window
// the real v4 ray_render draws on the booted, compiled Vaults (renderAt of arcade/tests/m8-common.mjs), bit for bit, billboards hidden.
// Needs arcade/build/v4.  Exit 1 on any difference.  Also writes build/verify-v4.json.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD, loadWalk, stillPoses, viewAttrs, windowColours, mulberry32 } from './lib.mjs';
import { record } from './vaults-run.mjs';
import { renderAt } from '../../../tests/m8-common.mjs';
import { castFrame, drawWalls, PAT, rowAddr, VIEW } from '../../../../src/tools/raycast-ref.js';
import { WIN_RUNS } from '../../../../tests/arcade-m8-vaults-script.mjs';

const walk = loadWalk();
const { m, S, runtimeSha } = record(WIN_RUNS, { stopAfter: 40 });
for (let i = 0; i < 16; i++) m.ram[S.SPR_TAB + 8 * i] = 0;                  // every billboard hidden
const attrs = viewAttrs(walk.attrs), rnd = mulberry32(1);
const winAt = []; for (let r = 0; r < VIEW.H; r++) for (let k = 0; k < 16; k++) winAt.push(rowAddr(VIEW.Y0 + r) + VIEW.X0 + k);
const inWin = new Uint8Array(6144); for (const a of winAt) inWin[a] = 1;

const cases = [...Object.entries(walk.walks).flatMap(([name, rows]) => rows.map((p) => ({ set: name, ...p }))), ...stillPoses(walk).map((p) => ({ set: 'stills', ...p }))];
let frames = 0, bytes = 0, badFrames = 0, badBytes = 0, outside = 0, attrBad = 0, control = 0, prev = null, first = null;
const per = {};
for (const c of cases) {
  const file = frames & 1, base = file ? 0x6000 : 0x4000;
  m.ram.set(c.map, S.MAP_RAM);
  for (const a of winAt) m.ram[base + a] = Math.floor(rnd() * 256);           // garbage: a byte the renderer misses shows
  const before = m.ram.slice(base, base + 6144);
  const got = renderAt(m, S, c, file);
  const ref = new Uint8Array(6144); drawWalls(ref, castFrame(c.map, c, 4), PAT);
  let n = 0;
  for (const a of winAt) if (got.bitmap[a] !== ref[a]) n++;
  for (let a = 0; a < 6144; a++) if (!inWin[a] && got.bitmap[a] !== before[a]) outside++;
  const gc = windowColours(got.bitmap, got.attrs), rc = windowColours(ref, attrs);
  if (gc.some((v, i) => v !== rc[i])) attrBad++;
  if (prev && winAt.some((a) => got.bitmap[a] !== prev[a])) control++;      // (the comparison against the previous pose's reference does differ: the check can fail)
  prev = ref;
  frames++; bytes += winAt.length; per[c.set] = (per[c.set] ?? 0) + 1;
  if (n) { badFrames++; badBytes += n; first ??= { set: c.set, tick: c.tick, name: c.name, x: c.x, y: c.y, a: c.a, bytes: n }; }
}
const out = { runtimeSha256: runtimeSha, walkSha256: walk.sha, frames, per, windowBytesCompared: bytes, framesDiffering: badFrames, bytesDiffering: badBytes,
  bytesChangedOutsideWindow: outside, framesWithOtherColours: attrBad, framesUnlikeThePreviousReference: control, first };
mkdirSync(BUILD, { recursive: true });
writeFileSync(join(BUILD, 'verify-v4.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
const ok = badFrames === 0 && outside === 0 && attrBad === 0 && control > frames / 3;
console.log(ok ? 'v4 JS picture = real v4 runtime picture: PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
