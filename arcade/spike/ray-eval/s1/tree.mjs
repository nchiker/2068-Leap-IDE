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
/** raybb.asm's recip_a reads the split table when s1/ray.asm sets S1_RECIP (ray.asm includes raybb.asm, so the switch is visible there). */
const RAYBB_EDITS = [['raybb.asm', `recip_a:
    ld l,a
    ld h,0
    add hl,hl
    ld de,RAY_RECIP
    add hl,de
    ld e,(hl)
    inc hl
    ld d,(hl)
    ret
`, `recip_a:
    IF S1_RECIP
    cp 128
    jr c,.lo
    ld l,a                      ; S1: n = 128..255 from the split table
    ld h,RAY_RECL>>8
    ld e,(hl)
    inc h
    ld d,(hl)
    ret
.lo:
    ld l,a
    ld h,0
    add hl,hl
    ld de,RAY_RECLO
    ELSE
    ld l,a
    ld h,0
    add hl,hl
    ld de,RAY_RECIP
    ENDIF
    add hl,de
    ld e,(hl)
    inc hl
    ld d,(hl)
    ret
`]];

/** A tree at build/trees/<name>.  rayText: the ray.asm to use (null = v4's own); edits: [old, new] applied to it (each old exactly once). */
export function s1Tree(name, { rayText = S1_RAY(), edits = [], layoutEdits = [] } = {}) {
  const v4 = readFileSync(V4_RAY, 'utf8');
  let text = rayText ?? v4;
  for (const [old, neu] of edits) text = patchText(text, old, neu, `${name}: ray.asm`);
  const patches = text === v4 ? [] : [['ray.asm', v4, text]];
  for (const [old, neu] of layoutEdits) patches.push(['layout.inc', old, neu]);
  if (rayText !== null) patches.push(...RAYBB_EDITS);
  return makeTree(join(BUILD, 'trees', name), patches);
}
