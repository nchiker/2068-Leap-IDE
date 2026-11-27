"use strict";
// variants.mjs -- S1: the builds measured (each a throwaway tree, built once per process).
//   s1      s1/ray.asm as it is (the difference DDA, CONTRACT section 1 items 1-3)
//   v4tree  v4's own ray.asm in a tree (a control: must measure exactly as arcade/build/v4)
import { s1Tree, S1_RAY } from './tree.mjs';

export const VARIANTS = {
  s1: () => ({}),
  v4tree: () => ({ rayText: null }),
};
const built = new Map();
export function buildVariant(name, extra = {}) {
  if (!VARIANTS[name]) throw new Error(`unknown variant ${name}`);
  if (!built.has(name)) built.set(name, s1Tree(name, { ...VARIANTS[name](), ...extra }));
  return built.get(name);
}
export { S1_RAY };
