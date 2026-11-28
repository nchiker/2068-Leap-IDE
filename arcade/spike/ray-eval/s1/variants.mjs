"use strict";
// variants.mjs -- S1: the builds measured (each a throwaway tree, built once per process).
//   s1      s1/ray.asm as it is: the difference DDA, the split reciprocal table, the inline e = 0 decode (the build all checks run on)
//   loop-only  the difference DDA alone (S1_RECIP = 0, S1_MUL8 = 0): the build of the first measurement
//   mul8    s1 with the 8-bit first-step multiply path (S1_MUL8 = 1; measured and rejected: see RESULTS.txt)
//   no-fast  s1 without the inline e = 0 decode (S1_FAST = 0): the build of the second measurement
//   v4tree  v4's own ray.asm in a tree (a control: must measure exactly as arcade/build/v4)
import { rmSync } from 'node:fs';
import { s1Tree, S1_RAY } from './tree.mjs';


export const VARIANTS = {
  s1: () => ({}),
  v4tree: () => ({ rayText: null }),
  'loop-only': () => ({ edits: [['S1_RECIP        EQU 1', 'S1_RECIP        EQU 0'], ['S1_FAST         EQU 1', 'S1_FAST         EQU 0']] }),
  'no-fast': () => ({ edits: [['S1_FAST         EQU 1', 'S1_FAST         EQU 0']] }),
  mul8: () => ({ edits: [['S1_MUL8         EQU 0', 'S1_MUL8         EQU 1']] }),
};
const built = new Map();
/** Build variant `name` (or a mutant: `extra` edits) in a tree of this process only (build/trees/<name>-<pid>), removed when the process
 *  exits, so that parallel runs never share a build directory (Doom BUILD_SPEEDUPS 9). */
export function buildVariant(name, extra = {}, tag = name) {
  if (!VARIANTS[name]) throw new Error(`unknown variant ${name}`);
  if (!built.has(tag)) {
    const base = VARIANTS[name]();
    const t = s1Tree(`${tag}-${process.pid}`, { ...base, ...extra, edits: [...(base.edits || []), ...(extra.edits || [])] });
    built.set(tag, t);
    if (built.size === 1) process.on('exit', () => { for (const x of built.values()) rmSync(x.out, { recursive: true, force: true }); });
  }
  return built.get(tag);
}
export { S1_RAY };
