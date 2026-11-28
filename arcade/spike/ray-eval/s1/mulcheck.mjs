"use strict";
// mulcheck.mjs -- S1: every generated multiply routine (gen_mul: all 256 m bytes x both kinds) against floor(m DE / 256) for every DE
// below 2,048 and every 7th above (the cast and the billboards call them with any DE).
//   node mulcheck.mjs [variant=s1]       exit 1 on a wrong product
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { buildVariant } from './variants.mjs';

const vname = process.argv[2] || 's1';
const t = buildVariant(vname);
const L = await import(pathToFileURL(join(t.out, 'arcade/spike/ray-eval/e0/lib.mjs')).href), R = L.R;
const M = L.machine(L.mapDef('m16'), 4), m = M.m, S = M.S;
let bad = 0, n = 0;
const DES = [];
for (let d = 0; d < 2048; d++) DES.push(d);
for (let d = 2048; d < 65536; d += 7) DES.push(d);
DES.push(65535);
for (const kind of [0, 1]) for (let mb = 0; mb < 256; mb++) {
  m.ram[S.RAY_MULXN] = mb ^ 0xFF; m.ram[S.RAY_MULXN + 1] = 0xFF;
  R.callRoutine(m, S.gen_mul, { a: mb, bc: kind, hl: S.RAY_MULXN });
  const mm = mb === 0 && kind ? 256 : mb;
  for (const de of DES) {
    const want = Math.floor(mm * de / 256) & 0xFFFF, got = R.callRoutine(m, S.RAY_MULXN + 2, { de }).hl;
    n++;
    if (got !== want) { bad++; if (bad < 8) console.log(`FAIL m ${mm} kind ${kind} DE ${de}: ${got}, want ${want}`); }
  }
}
console.log(`${vname}: ${n.toLocaleString('en-US')} products, ${bad} wrong`);
process.exit(bad ? 1 : 0);
