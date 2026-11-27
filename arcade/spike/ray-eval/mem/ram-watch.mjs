#!/usr/bin/env node
"use strict";
// ram-watch.mjs -- the M4 watch: the Vaults win, lose and idle runs on arcade/build/v4 (build it first), every CPU read and write of $4000-$FFFF by phase
// (watch-lib.mjs), printed per region of the audit and as maximal untouched ranges.  Also the reachability evidence M1 uses: which bytes of the runtime
// ROM were executed or read as data, per phase, in the sprite / skip / assets / mode modules.
//   node arcade/spike/ray-eval/mem/ram-watch.mjs
import { watch, RUNS, PHASES, RD, WR, EX } from './watch-lib.mjs';

const REGIONS = [
  [0x4000, 0x57FF, 'file 1 bitmap'], [0x5800, 0x5AFF, 'file 1 attributes'], [0x5B00, 0x5CE1, 'RAY_RAM code: row chain, DDA, billboard tails'],
  [0x5CE2, 0x5DF5, 'six generated multiply routines'], [0x5DF6, 0x5FFF, 'chunk 2 tail'],
  [0x6000, 0x77FF, 'file 2 bitmap'], [0x7800, 0x7AFF, 'file 2 attributes'], [0x7B00, 0x7FFF, 'chunk 3 tail'],
  [0x8000, 0xBFFF, 'under DOCK chunks 4-5 (game image)'],
  [0xC000, 0xC07F, 'PHASE_OFF'], [0xC080, 0xC0BF, 'RAY_PATM'], [0xC0C0, 0xC0CF, 'RAY_BLIST'], [0xC0D0, 0xC0FF, 'after RAY_BLIST'], [0xC100, 0xC2FF, 'RAY_COS'],
  [0xC300, 0xC6FF, 'RAY_RECIP'], [0xC700, 0xCCFF, 'RAY_HGT'], [0xCD00, 0xCD7F, 'RAY_HHR / RAY_PIR'], [0xCD80, 0xCDFF, 'after RAY_PIR'],
  [0xCE00, 0xD0FF, 'CELL_TILE'], [0xD100, 0xD3FF, 'CELL_ATTR'], [0xD400, 0xD45F, 'DIRTY0'], [0xD460, 0xD4DF, 'SPR_TAB'], [0xD4E0, 0xD4FF, 'T2 free'],
  [0xD500, 0xD55F, 'DIRTY1'], [0xD560, 0xD5DF, 'SPR_DRAWN'], [0xD5E0, 0xD5FF, 'T4 free'], [0xD600, 0xD67F, 'TILE_ATTR'], [0xD680, 0xD6FF, 'AST'],
  [0xD700, 0xD7FF, 'POOL_C'], [0xD800, 0xDFFF, 'GLYPH_TAB'],
  [0xE000, 0xE0AF, 'runtime variables'], [0xE0B0, 0xE0F7, 'SK_RECT + skip scratch'], [0xE0F8, 0xE0FB, 'V_BORDER / V_NMAP / V_MAPTAB'], [0xE0FC, 0xE0FF, 'V_FREE2'],
  [0xE100, 0xE13F, 'BB_TAB'], [0xE140, 0xE1AD, 'ray pose and render state'], [0xE1AE, 0xE1BF, 'V4VARS tail'], [0xE1C0, 0xE1FF, 'FC_VARS (frame cache scratch)'],
  [0xE200, 0xE9FF, 'GAME_VARS'], [0xEA00, 0xEDFF, 'MAP_RAM'], [0xEE00, 0xEEFF, 'above the map'], [0xEF00, 0xEFFF, 'RAY_BREC'], [0xF000, 0xF1FF, 'below POOL_B'],
  [0xF200, 0xF6FF, 'RAY_BCODE'], [0xF700, 0xF77F, 'RAY_DISTL / RAY_DISTH'], [0xF780, 0xFA7F, 'rest of POOL_B'], [0xFA80, 0xFAFF, 'T3 (tile operations)'],
  [0xFB00, 0xFB01, 'stack canary'], [0xFB02, 0xFEFF, 'stack'], [0xFF00, 0xFF2A, 'music state'], [0xFF2B, 0xFFDF, 'above the music state'],
  [0xFFE0, 0xFFE6, 'hand-off record'], [0xFFE7, 0xFFFF, 'top of memory'],
].map(([from, to, name]) => ({ from, to, name }));
for (let i = 0, next = 0x4000; i < REGIONS.length; i++) { if (REGIONS[i].from !== next) throw new Error('region table has a hole at ' + next.toString(16)); next = REGIONS[i].to + 1; }

const hex = (v) => '$' + v.toString(16).toUpperCase().padStart(4, '0');
const acc = { flags: new Uint16Array(65536), who: new Map() };
let last;
for (const name of Object.keys(RUNS)) {
  const t0 = Date.now();
  last = watch(name, { regions: REGIONS, acc });
  const ray = last.ticks.filter((t) => t.ray).length;
  console.log(`run ${name}: ${last.ticks.length} ticks (${ray} with the view on, ${last.ticks.length - ray} off), ${last.switches} view switches, SP min ${hex(last.spMin)} (${last.S.STACK_TOP - last.spMin} bytes of stack), canary ${hex(last.canary)}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
const S = last.S, flags = acc.flags;
console.log(`game variables of Vaults (compiler usage): ${last.res.usage.gameVars.used} of ${last.res.usage.gameVars.available} bytes, from ${hex(S.GAME_VARS_BASE)}`);

console.log('\nper region (R / W seen per phase; "bytes" = bytes with any CPU access in that phase)\n');
console.log('range         size  name                                          boot    ray: bytes  noray: bytes');
for (const [i, r] of REGIONS.entries()) {
  let bits = 0, ray = 0, noray = 0;
  for (let a = r.from; a <= r.to; a++) { bits |= flags[a]; if (flags[a] & (RD(1) | WR(1))) ray++; if (flags[a] & (RD(2) | WR(2))) noray++; }
  const rw = (p) => (bits & RD(p) ? 'R' : '-') + (bits & WR(p) ? 'W' : '-');
  console.log(`${hex(r.from)}-${hex(r.to).slice(1)} ${String(r.to - r.from + 1).padStart(6)}  ${r.name.padEnd(46)}${rw(0)}      ${rw(1)} ${String(ray).padStart(5)}    ${rw(2)} ${String(noray).padStart(5)}`);
  for (const p of [1, 2]) for (const k of ['R', 'W']) { const s = acc.who.get(`${i}|${p}|${k}`); if (s) console.log(`${' '.repeat(22)}${PHASES[p]} ${k}: ${[...s].sort().join(' ')}`); }
}

function ranges(test, lo = 0x4000, hi = 0xFFFF, min = 16) {
  const out = [];
  for (let a = lo, s = -1; a <= hi + 1; a++) {
    if (a <= hi && test(a)) { if (s < 0) s = a; } else if (s >= 0) { if (a - s >= min) out.push([s, a - 1]); s = -1; }
  }
  return out;
}
const show = (title, mask) => {
  console.log(`\n${title}`);
  let sum = 0;
  for (const [a, b] of ranges((x) => !(flags[x] & mask) && !(x >= 0x8000 && x < 0xC000))) { sum += b - a + 1; console.log(`  ${hex(a)}-${hex(b)}  ${b - a + 1}`); }
  console.log(`  total in ranges of 16 or more: ${sum}`);
};
show('never read or written by the CPU in ANY phase, boot included (ranges >= 16 bytes)', RD(0) | WR(0) | RD(1) | WR(1) | RD(2) | WR(2));
show('never read or written after boot (ray and noray ticks)', RD(1) | WR(1) | RD(2) | WR(2));
show('never read or written in ray ticks', RD(1) | WR(1));

console.log('\nruntime ROM modules with 2D code: bytes executed (instruction starts) or read as data, per phase');
const data = (p) => RD(p);
for (const name of ['sprite', 'skip', 'assets', 'mode']) {
  const m = last.rep.mods.find((x) => x.name === name);
  const per = PHASES.map((_, p) => { let x = 0, d = 0; for (let a = m.from; a < m.to; a++) { if (flags[a] & EX(p)) x++; if (flags[a] & data(p)) d++; } return `${x} instr, ${d} data bytes`; });
  console.log(`  ${name.padEnd(7)} ${hex(m.from)}-${hex(m.to - 1)}  boot: ${per[0]}  |  ray: ${per[1]}  |  noray: ${per[2]}`);
}
console.log('\nsymbols of sprite / skip / assets executed or read, by phase');
const syms = Object.entries(last.rep.sym).filter(([k]) => !k.includes('.') && !/^M_/.test(k));
for (const name of ['sprite', 'skip', 'assets', 'mode']) {
  const m = last.rep.mods.find((x) => x.name === name);
  const inMod = syms.filter(([k, v]) => v >= m.from && v < m.to && !/_(LEN|BYTES|END)$/.test(k)).sort((a, b) => a[1] - b[1]);
  console.log(`  ${name}: ` + inMod.map(([k, v], i) => {
    const to = inMod[i + 1]?.[1] ?? m.to;
    let bits = 0; for (let a = v; a < to; a++) bits |= flags[a];
    const ph = PHASES.filter((_, p) => bits & (EX(p) | RD(p))).join('+') || 'never';
    return `${k}[${ph}]`;
  }).join(' '));
}
