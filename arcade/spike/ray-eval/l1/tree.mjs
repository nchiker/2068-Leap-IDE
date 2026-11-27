"use strict";
// tree.mjs -- shared by L1 and L2: a throwaway copy of the repository in which only arcade/runtime/v4 is patched, so that the production
// tools, the E0 perf code and the E0 look code run unchanged against the patched runtime.  A patch is [file, old, new]; `old` must occur
// exactly once.  (The method of mem/m1/make-tree.mjs, with a patch list instead of a copied source tree.)
import { cpSync, rmSync, mkdirSync, symlinkSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, '../../../..');

export function patchText(text, old, neu, what) {
  const n = text.split(old).length - 1;
  if (n !== 1) throw new Error(`patch of ${what}: the old text occurs ${n} times:\n${old}`);
  return text.replace(old, () => neu);
}

/** Make and build a tree at `out` with `patches` applied to its runtime v4.  -> { out, image (runtime.bin), syms, load(path) } */
export function makeTree(out, patches = []) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'arcade/spike/ray-eval'), { recursive: true });
  for (const d of ['src', 'tests', 'arcade/tools', 'arcade/tests', 'arcade/runtime', 'arcade/examples', 'arcade/dist']) cpSync(join(ROOT, d), join(out, d), { recursive: true });
  for (const d of ['e0', 'look']) cpSync(join(ROOT, 'arcade/spike/ray-eval', d), join(out, 'arcade/spike/ray-eval', d), { recursive: true, filter: (s) => !s.endsWith('/build') });
  if (existsSync(join(ROOT, 'package.json'))) cpSync(join(ROOT, 'package.json'), join(out, 'package.json'));
  symlinkSync(join(ROOT, 'tsrun'), join(out, 'tsrun'));
  for (const [file, old, neu] of patches) {
    const f = join(out, 'arcade/runtime/v4', file);
    writeFileSync(f, patchText(readFileSync(f, 'utf8'), old, neu, file));
  }
  execFileSync('node', [join(out, 'arcade/tools/build-runtime-v4.mjs')], { stdio: ['ignore', 'pipe', 'inherit'] });
  const b = join(out, 'arcade/build/v4');
  const syms = {};
  for (const line of readFileSync(join(b, 'runtime.sym'), 'utf8').split('\n')) {
    const m = line.match(/^(\S+):\s+EQU\s+0x([0-9A-Fa-f]+)/);
    if (m) syms[m[1]] = parseInt(m[2], 16);
  }
  return { out, image: readFileSync(join(b, 'runtime.bin')), syms, load: (p) => import(pathToFileURL(join(out, p)).href) };
}

/** Module sizes (M_<name>_S / _E), RT_END and the free bytes after it. */
export function romReport(syms) {
  const mods = {};
  for (const k of Object.keys(syms)) { const m = k.match(/^M_(\w+)_S$/); if (m) mods[m[1].toLowerCase()] = syms[`M_${m[1]}_E`] - syms[k]; }
  return { mods, rtEnd: syms.RT_END, free: 0x4000 - syms.RT_END };
}
/** The production runtime, built by `node arcade/tools/build-runtime-v4.mjs`. */
export const productionImage = () => readFileSync(join(ROOT, 'arcade/build/v4/runtime.bin'));
