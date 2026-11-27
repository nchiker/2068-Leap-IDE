#!/usr/bin/env node
"use strict";
// record-walk.mjs -- writes walk.json (CONTRACT section 1): the poses and maps the real v4 runtime renders while the compiled Vaults plays the two
// recorded runs.  Needs arcade/build/v4 (node arcade/tools/build-runtime-v4.mjs).
//   node record-walk.mjs            write walk.json
//   node record-walk.mjs --check    record again and compare with the stored walk.json (exit 1 when it differs)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HERE } from './lib.mjs';
import { record } from './vaults-run.mjs';
import { WIN_RUNS, LOSE_RUNS } from '../../../../tests/arcade-m8-vaults-script.mjs';

const maps = [], walks = {};
const mapIndex = (m) => { const s = Buffer.from(m).toString('base64'); let i = maps.indexOf(s); if (i < 0) i = maps.push(s) - 1; return i; };
let attrs = null, runtimeSha = null;
for (const [name, runs] of [['win', WIN_RUNS], ['lose', LOSE_RUNS]]) {
  const r = record(runs);
  walks[name] = r.frames.map((f) => [f.tick, f.x, f.y, f.a, mapIndex(f.map)]);
  attrs ??= r.attrs; runtimeSha = r.runtimeSha;
  if (r.attrs.top !== attrs.top || r.attrs.bottom !== attrs.bottom) throw new Error('the two runs show different window attributes');
  console.log(`${name}: ${walks[name].length} rendered frames, ticks ${walks[name][0][0]}..${walks[name].at(-1)[0]}`);
}
const row = (r) => JSON.stringify(r);
const text = `{\n"source": "compiled arcade/examples/vaults.arc on runtime v4, tests/arcade-m8-vaults-script.mjs",\n"runtimeSha256": "${runtimeSha}",\n`
  + `"attrs": ${JSON.stringify(attrs)},\n"fields": ["tick", "x", "y", "a", "map"],\n"walks": {\n`
  + Object.entries(walks).map(([k, v]) => `"${k}": [\n${v.map(row).join(',\n')}\n]`).join(',\n') + `\n},\n"maps": [\n${maps.map(row).join(',\n')}\n]\n}\n`;
const file = join(HERE, 'walk.json');
if (process.argv.includes('--check')) {
  const same = readFileSync(file, 'utf8') === text;
  console.log(same ? 'walk.json: the same walk' : 'walk.json DIFFERS from a new recording');
  process.exit(same ? 0 : 1);
}
writeFileSync(file, text);
console.log(`walk.json: ${maps.length} maps, window attributes top $${attrs.top.toString(16)} bottom $${attrs.bottom.toString(16)}`);
