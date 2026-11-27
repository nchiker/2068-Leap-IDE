"use strict";
// tree.mjs -- S1: a throwaway tree (l1/tree.mjs's method) whose runtime v4 has s1/ray.asm, or a variant of it, as ray.asm.
// Each tree has its own build directory, so trees can be built and run in parallel.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTree, patchText, romReport } from '../l1/tree.mjs';
export { romReport, patchText };

export const HERE = dirname(fileURLToPath(import.meta.url));
export const BUILD = join(HERE, 'build');
const V4_RAY = join(HERE, '../../../runtime/v4/ray.asm');
export const S1_RAY = () => readFileSync(join(HERE, 'ray.asm'), 'utf8');

/** A tree at build/trees/<name>.  rayText: the ray.asm to use (null = v4's own); edits: [old, new] applied to it (each old exactly once). */
export function s1Tree(name, { rayText = S1_RAY(), edits = [], layoutEdits = [] } = {}) {
  const v4 = readFileSync(V4_RAY, 'utf8');
  let text = rayText ?? v4;
  for (const [old, neu] of edits) text = patchText(text, old, neu, `${name}: ray.asm`);
  const patches = text === v4 ? [] : [['ray.asm', v4, text]];
  for (const [old, neu] of layoutEdits) patches.push(['layout.inc', old, neu]);
  return makeTree(join(BUILD, 'trees', name), patches);
}
