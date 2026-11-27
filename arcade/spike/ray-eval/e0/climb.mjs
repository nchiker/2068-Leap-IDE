"use strict";
// E0: exact evaluation with a cache, and the hill climb on exact T (CONTRACT.md section 3, item 3).  Shared by search.mjs and probe.mjs.
import { isLegal, keyOf } from './lib.mjs';

export const METRICS = ['total', 'cast', 'draw'];
export const strip = ({ x, y, a, total, cast, draw }) => ({ x, y, a, total, cast, draw });

export function searcher(def, M) {
  const seen = new Map();                        // key -> { x, y, a, total, cast, draw }
  function exact(p) {
    const k = keyOf(p);
    let e = seen.get(k);
    if (!e) { M.cold(p); const r = M.measure(p); e = { x: p.x, y: p.y, a: p.a, total: r.total, cast: r.cast, draw: r.draw }; seen.set(k, e); }
    return e;
  }
  /** Descending by the metric; ties by pose (so that nothing depends on the order of discovery). */
  const order = (metric) => (u, v) => v[metric] - u[metric] || keyOf(u) - keyOf(v);
  const ranked = (metric) => [...seen.values()].sort(order(metric));
  const angDist = (a, b) => Math.min((a - b) & 255, (b - a) & 255);
  /** The best `n` poses of which no two are in the same cell within `da` angle steps. */
  function distinct(list, n, da = 8) {
    const out = [];
    for (const p of list) {
      if (out.some((q) => (q.x >> 8) === (p.x >> 8) && (q.y >> 8) === (p.y >> 8) && angDist(p.a, q.a) <= da)) continue;
      out.push(p);
      if (out.length === n) break;
    }
    return out;
  }
  const randomPose = (r) => { const [cx, cy] = def.empty[r.int(0, def.empty.length - 1)]; return { x: cx * 256 + r.int(0, 255), y: cy * 256 + r.int(0, 255), a: r.int(0, 255) }; };

  // ---- 3. hill climbing on exact T -------------------------------------------------------------------------------------------------
  const MOVES = [];
  for (const d of [1, 2, 4, 8, 16, 32, 64, 128, 256]) for (const s of [d, -d]) { MOVES.push([s, 0, 0]); MOVES.push([0, s, 0]); }
  for (const d of [1, 4, 16, 64, 128, 256]) for (const sx of [d, -d]) for (const sy of [d, -d]) MOVES.push([sx, sy, 0]);
  for (const d of [1, 2, 3, 4, 8, 16, 32, 64, 128]) for (const s of [d, -d]) MOVES.push([0, 0, s]);
  for (const d of [1, 16]) for (const s of [d, -d]) for (const da of [1, -1]) { MOVES.push([s, 0, da]); MOVES.push([0, s, da]); }

  /** The best of `poses` if it beats `cur`, else null. */
  function improve(cur, metric, poses) {
    let b = cur;
    for (const p of poses) { if (!isLegal(def, p)) continue; const e = exact(p); if (e[metric] > b[metric]) b = e; }
    return b === cur ? null : b;
  }
  const LINES = [
    (c) => Array.from({ length: 256 }, (_, v) => ({ x: (c.x & 0xFF00) | v, y: c.y, a: c.a })),
    (c) => Array.from({ length: 256 }, (_, v) => ({ x: c.x, y: (c.y & 0xFF00) | v, a: c.a })),
    (c) => Array.from({ length: 256 }, (_, v) => ({ x: c.x, y: c.y, a: v })),
    (c) => def.empty.map(([cx, cy]) => ({ x: cx * 256 + (c.x & 255), y: cy * 256 + (c.y & 255), a: c.a })),
  ];
  function climb(start, metric) {
    let cur = start;
    for (;;) {
      const n = improve(cur, metric, MOVES.map(([dx, dy, da]) => ({ x: cur.x + dx, y: cur.y + dy, a: (cur.a + da) & 255 })));
      if (n) { cur = n; continue; }
      let moved = false;
      for (const line of LINES) { const b = improve(cur, metric, line(cur)); if (b) { cur = b; moved = true; } }
      if (!moved) return cur;
    }
  }
  return { seen, exact, ranked, distinct, randomPose, climb };
}
