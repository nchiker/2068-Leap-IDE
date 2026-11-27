#!/usr/bin/env node
"use strict";
// byte-report.mjs -- module byte report of a runtime build from its runtime.sym (the M_<name>_S / M_<name>_E labels), with the gaps the labels
// do not cover.  Usage: node arcade/spike/ray-eval/mem/byte-report.mjs [runtime.sym [other.sym]]   (two files: the second is compared with the first)
// Default: arcade/build/v4/runtime.sym (build it first: node arcade/tools/build-runtime-v4.mjs).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const ROM = 0x4000;
const hex = (v) => '$' + v.toString(16).toUpperCase().padStart(4, '0');

export function report(symFile) {
  const sym = {};
  for (const l of readFileSync(symFile, 'utf8').split('\n')) { const m = l.match(/^(\S+):\s+EQU\s+0x([0-9A-Fa-f]+)/); if (m) sym[m[1]] = parseInt(m[2], 16); }
  const mods = [];
  for (const k of Object.keys(sym)) {
    const m = k.match(/^M_(\w+)_S$/);
    if (m && sym[`M_${m[1]}_E`] !== undefined && sym[k] < ROM) mods.push({ name: m[1].toLowerCase(), from: sym[k], to: sym[`M_${m[1]}_E`] });
  }
  mods.sort((a, b) => a.from - b.from || a.to - b.to);
  const used = new Uint8Array(ROM);
  for (const m of mods) for (let a = m.from; a < m.to; a++) { if (used[a]) throw new Error(`modules overlap at ${hex(a)} (${m.name})`); used[a] = 1; }
  const gaps = [];
  for (let a = 0; a < sym.RT_END; a++) if (!used[a]) { const g = gaps[gaps.length - 1]; if (g && g.to === a) g.to++; else gaps.push({ from: a, to: a + 1 }); }
  const labelled = used.reduce((n, v) => n + v, 0);
  const gapBytes = gaps.reduce((n, g) => n + g.to - g.from, 0);
  return { sym, mods, gaps, labelled, gapBytes, end: sym.RT_END, tailFree: ROM - sym.RT_END };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = report(process.argv[2] ?? join(ROOT, 'arcade/build/v4/runtime.sym'));
  const b = process.argv[3] ? report(process.argv[3]) : null;
  const names = [...new Set([...a.mods.map((m) => m.name), ...(b ? b.mods.map((m) => m.name) : [])])];
  const size = (r, n) => { const m = r.mods.find((x) => x.name === n); return m ? m.to - m.from : 0; };
  console.log(`module        from   to     bytes${b ? '   second   delta' : ''}`);
  for (const n of names) {
    const m = a.mods.find((x) => x.name === n);
    console.log(`${n.padEnd(12)}  ${m ? hex(m.from) : '     '}  ${m ? hex(m.to) : '     '}  ${String(size(a, n)).padStart(5)}${b ? `   ${String(size(b, n)).padStart(6)}  ${String(size(b, n) - size(a, n)).padStart(6)}` : ''}`);
  }
  for (const [label, r] of [['first', a], ...(b ? [['second', b]] : [])]) {
    console.log(`\n${label}: module bytes ${r.labelled}; gaps below RT_END ${r.gapBytes} (${r.gaps.map((g) => `${hex(g.from)}+${g.to - g.from}`).join(' ')})`);
    console.log(`${label}: RT_END ${hex(r.end)}; free after RT_END ${r.tailFree}; 16,384 - module bytes = ${ROM - r.labelled}`);
  }
  if (b) console.log(`\nfreed after RT_END: ${b.tailFree - a.tailFree}; module bytes removed: ${a.labelled - b.labelled}`);
}
