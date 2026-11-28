"use strict";
// prodtests.mjs -- S1: the production runtime v4 tests that cover what the E0 tools do not (billboards, whole games, register discipline
// with an interrupt at every instruction boundary, the routines, the memory map) run once, unchanged, on the S1 build's tree.
// Expected failure: m8-runtime.mjs's reciprocal table check (it reads v4's interleaved layout; S1 splits the table: sweep-z80.mjs checks it).
//   node prodtests.mjs        -> prodtests-output.txt
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildVariant } from './variants.mjs';
import { HERE } from './tree.mjs';

const t = buildVariant('s1');
const out = [];
for (const name of ['m8-runtime', 'm8-runtime-regs', 'm8-runtime-api', 'm8-runtime-mem', 'm8-runtime-perf']) {
  let text;
  try { text = execFileSync('node', [join(t.out, 'arcade/tests', `${name}.mjs`)], { cwd: t.out, encoding: 'utf8', maxBuffer: 1 << 26 }); }
  catch (e) { text = String(e.stdout || '') + String(e.stderr || ''); }
  const lines = text.split('\n').filter((l) => /FAIL|PASS:|passed/.test(l));
  out.push(`== ${name}`, ...lines);
}
writeFileSync(join(HERE, 'prodtests-output.txt'), out.join('\n') + '\n');
console.log(out.join('\n'));
