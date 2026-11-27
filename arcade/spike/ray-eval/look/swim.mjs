#!/usr/bin/env node
"use strict";
// swim.mjs -- the swim metric (CONTRACT sections 3 and 4) of frame sets over the stored walk.
//   node swim.mjs build/frames/v4.frames.json ...      print the table, write build/swim.json
//   node swim.mjs --sanity                             the sanity check of CONTRACT section 5 (needs the frame sets solid, anchored, noise,
//                                                      screencheck, v4); writes build/swim.json; exit 1 when the order is not the expected one
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { BUILD, loadWalk, readFrameSet, walkGeometry, swim, CLASSES } from './lib.mjs';

const args = process.argv.slice(2);
const sanity = args.includes('--sanity');
const files = sanity ? ['solid', 'anchored', 'noise', 'screencheck', 'v4'].map((n) => join(BUILD, 'frames', `${n}.frames.json`)) : args.map((f) => resolve(f));
if (!files.length) { console.error('usage: node swim.mjs file.frames.json ... | --sanity'); process.exit(2); }
const walk = loadWalk(), geos = new Map(), results = {};
const geoOf = (name, colw) => { const k = `${name}/${colw}`; if (!geos.has(k)) geos.set(k, walkGeometry(walk.walks[name], colw)); return geos.get(k); };
for (const f of files) {
  const set = readFrameSet(f, walk);
  results[set.name] = Object.fromEntries(Object.entries(set.walks).map(([w, frames]) => [w, swim(walk.walks[w], geoOf(w, set.colw), frames)]));
}
const pad = (s, n) => String(s).padStart(n);
for (const w of Object.keys(walk.walks)) {
  console.log(`\n${w} walk${w === 'win' ? ' (primary: moving)' : ''}: swim = anchored error %, then (flicker %)`);
  const first = Object.values(results)[0][w];
  console.log('look'.padEnd(14) + CLASSES.map((c) => pad(`${c} (${first[c].pairs} pairs)`, 24)).join('') + '  coverage % (moving)');
  for (const [name, r] of Object.entries(results)) console.log(name.padEnd(14) + CLASSES.map((c) => pad(`${r[w][c].swim.toFixed(2)} (${r[w][c].flicker.toFixed(2)})`, 24)).join('') + pad(r[w].moving.coverage.toFixed(2), 12));
}
mkdirSync(BUILD, { recursive: true });
writeFileSync(join(BUILD, 'swim.json'), JSON.stringify({ walkSha256: walk.sha, results }, null, 1));
if (sanity) {
  // coverage depends on geometry only
  for (const w of Object.keys(walk.walks)) if (new Set(Object.values(results).map((r) => r[w].moving.compared)).size !== 1) { console.log('FAIL: the compared pixel count differs between looks'); process.exit(1); }
  const s = (n) => results[n].win.moving.swim;
  const ok = s('solid') < s('anchored') && s('anchored') < s('noise');
  console.log(`\nsanity (expected solid < anchored < noise, primary figure): ${s('solid').toFixed(2)} / ${s('anchored').toFixed(2)} / ${s('noise').toFixed(2)}: ${ok ? 'PASS' : 'FAIL (the metric gets the order wrong; do not tune it)'}`);
  console.log(`diagnostic, screen-fixed checker (no expected order): ${s('screencheck').toFixed(2)}`);
  process.exit(ok ? 0 : 1);
}
