#!/usr/bin/env node
"use strict";
// make-tree.mjs -- a throwaway copy of the repository in which only arcade/runtime/v4 differs: the M1 cut copy (./runtime) at a chosen stage.
// The production tests and build tools then run from it unchanged.  (Copies, not links: Node resolves a linked module to its real path.)
//   node arcade/spike/ray-eval/mem/m1/make-tree.mjs <stage 0..3> [out directory]      default out: arcade/build/ray-eval-m1/stage-<n>
// Stage 0 = production v4 (assembles byte-identical), 1 = without sprite.asm / skip.asm and what cannot assemble without them, 2 = also the 2D-only
// code that stage 1 leaves dead, 3 = also the 2D forms of RT_SHOW and RT_HIT.  The runtime of a tree is built by: node <out>/arcade/tools/build-runtime-v4.mjs
import { cpSync, rmSync, mkdirSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../../../..');

export function makeTree(stage, out = join(ROOT, `arcade/build/ray-eval-m1/stage-${stage}`)) {
  if (![0, 1, 2, 3].includes(stage)) throw new Error('stage must be 0..3');
  out = resolve(out);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'arcade'), { recursive: true });
  for (const d of ['src', 'tests', 'docs', 'arcade/tools', 'arcade/tests', 'arcade/runtime', 'arcade/examples', 'arcade/dist']) cpSync(join(ROOT, d), join(out, d), { recursive: true });
  if (existsSync(join(ROOT, 'package.json'))) cpSync(join(ROOT, 'package.json'), join(out, 'package.json'));
  symlinkSync(join(ROOT, 'tsrun'), join(out, 'tsrun'));
  rmSync(join(out, 'arcade/runtime/v4'), { recursive: true });
  cpSync(join(HERE, 'runtime'), join(out, 'arcade/runtime/v4'), { recursive: true });
  writeFileSync(join(out, 'arcade/runtime/v4/stage.inc'), `M1_STAGE        EQU ${stage}\n`);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(makeTree(Number(process.argv[2]), process.argv[3]));
