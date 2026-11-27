"use strict";
// variants.mjs -- S1: the builds measured (each a throwaway tree, built once per process).
//   s1      s1/ray.asm as it is (the difference DDA, CONTRACT section 1 items 1-3)
//   loop-only  the difference DDA alone (S1_RECIP = 0, S1_MUL8 = 0): the build of the first measurement
//   mul8    s1 with the 8-bit first-step multiply path (S1_MUL8 = 1; measured and rejected: see RESULTS.txt)
//   v4tree  v4's own ray.asm in a tree (a control: must measure exactly as arcade/build/v4)
import { s1Tree, S1_RAY } from './tree.mjs';

export const VARIANTS = {
  s1: () => ({}),
  v4tree: () => ({ rayText: null }),
  'loop-only': () => ({ edits: [['S1_RECIP        EQU 1', 'S1_RECIP        EQU 0']] }),
  mul8: () => ({ edits: [['S1_MUL8         EQU 0', 'S1_MUL8         EQU 1']] }),
};
const built = new Map();
export function buildVariant(name, extra = {}) {
  if (!VARIANTS[name]) throw new Error(`unknown variant ${name}`);
  if (!built.has(name)) built.set(name, s1Tree(name, { ...VARIANTS[name](), ...extra }));
  return built.get(name);
}
export { S1_RAY };
