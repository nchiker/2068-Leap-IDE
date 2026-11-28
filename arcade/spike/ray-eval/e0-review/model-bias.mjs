"use strict";
// E0 review: the e0 model's error where the search needs it.  e0 fits its model to random poses and quotes its error on other random
// poses.  Here: a model fitted the e0 way (random poses only, e0's feature set) is tested on (a) other random poses, (b) the e0 set's
// 'worst' and 'hand' poses (the top and the edge cases).  A model that under-rates the top would hide poses there.
//   node model-bias.mjs
import { mapDef, machine, featureFn, dot, NF, exactFn, rng, LISTS, METRICS, e0Poses } from './rlib.mjs';
import { fit } from '../e0/model.mjs';

const q = (a) => { const s = [...a].sort((u, v) => u - v); return `${s[0]} .. ${s[s.length - 1]} (median ${s[s.length >> 1]})`; };
for (const name of LISTS) for (const colw of [4, 2]) {
  const def = mapDef(name), M = machine(def, colw), feat = featureFn(def, colw), { exact } = exactFn(M), r = rng(0xEF00 + LISTS.indexOf(name) * 10 + colw);
  const rand = () => { const [cx, cy] = def.empty[r.int(0, def.empty.length - 1)]; return { x: cx * 256 + r.int(0, 255), y: cy * 256 + r.int(0, 255), a: r.int(0, 255) }; };
  const F = (p) => Float64Array.from(feat(p, new Float64Array(NF)));
  const train = Array.from({ length: 4000 }, rand), test = Array.from({ length: 1500 }, rand);
  const fixture = e0Poses().lists[name].poses, worst = fixture.filter((p) => p.tag === 'worst'), hand = fixture.filter((p) => p.tag === 'hand');
  const Wt = {}, rows = train.map(F);
  for (const k of ['total', 'cast']) Wt[k] = fit(rows, train.map((p) => exact(p)[k]));
  const err = (ps, k) => ps.map((p) => Math.round(exact(p)[k] - dot(Wt[k], F(p))));
  console.log(`${name} colw ${colw}: exact - model, total: random ${q(err(test, 'total'))}; e0 worst ${q(err(worst, 'total'))}; hand ${q(err(hand, 'total'))}`);
}
