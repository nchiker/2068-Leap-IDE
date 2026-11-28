"use strict";
// bytes.mjs -- S1 CONTRACT (c): ROM and RAM bytes of the S1 builds against v4 (runtime.sym of each tree and of arcade/build/v4), and a
// scan of the new source for undocumented instructions.
//   node bytes.mjs
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildVariant } from './variants.mjs';
import { HERE, romReport } from './tree.mjs';

const v4syms = {};
for (const line of readFileSync(join(HERE, '../../../build/v4/runtime.sym'), 'utf8').split('\n')) { const m = line.match(/^(\S+):\s+EQU\s+0x([0-9A-Fa-f]+)/); if (m) v4syms[m[1]] = parseInt(m[2], 16); }
const hex = (v) => '$' + v.toString(16).toUpperCase().padStart(4, '0');
const row = (label, S) => {
  const r = romReport(S);
  return `| ${label} | ${r.mods.ray} | ${r.rtEnd} | ${r.free} | ${hex(S.RAY_RAM)}-${hex(S.RAY_MUL_END - 1)} (${S.RAY_MUL_END - S.RAY_RAM} B) | ${hex(S.RAY_MULXN)} |`;
};
console.log('| build | ray module (ROM, B) | runtime end | ROM free of 16,384 | RAY_RAM used | multiply buffers from |');
console.log('|---|---|---|---|---|---|');
console.log(row('v4 (arcade/build/v4)', v4syms));
for (const v of ['loop-only', 's1', 'mul8']) console.log(row(`S1 ${v}`, buildVariant(v).syms));
const src = readFileSync(join(HERE, 'ray.asm'), 'utf8').split('\n').map((l) => l.replace(/;.*/, ''));
const undoc = src.map((l, i) => [i + 1, l]).filter(([, l]) => /\b(ixh|ixl|iyh|iyl|xh|xl|yh|yl|sll|sli)\b|\bin f\b|out \(c\),\s*0/i.test(l));
console.log(`\nundocumented instructions in s1/ray.asm (code, not comments): ${undoc.length ? undoc.map(([n, l]) => `line ${n}: ${l.trim()}`).join('; ') : 'none'}`);
console.log('RAM tables: v4 RAY_RECIP $C300-$C6FF (512 words); S1 RAY_RECL $C300, RAY_RECH $C400, RAY_RECLO $C500-$C5FF (RECIP[0..127]); $C600-$C6FF no longer used (256 B).');
console.log('Variables: S1 no longer uses R_DX, R_DY, R_SDX (6 B of V4VARS) and adds none.');
