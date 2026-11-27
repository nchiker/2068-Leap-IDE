"use strict";
// E0: assembles the fixture poses.json (and search-report.json) from the six search and six probe results.  CONTRACT.md section 4.  Deterministic.
//   node search-all.mjs && node search-all.mjs probe && node make-poses.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { R, rng, HERE, LISTS, COLWS, N_POSES, mapDef, isLegal, keyOf } from './lib.mjs';
import { handPoses } from './hand.mjs';

const TAKE = { total: 20, cast: 12, draw: 8 };              // distinct worst poses taken per metric and colw
const report = {}, lines = [];
for (const [li, name] of LISTS.entries()) {
  const def = mapDef(name), poses = [], at = new Map();
  const add = (p, tag, note) => {
    if (!isLegal(def, p)) throw new Error(`${name}: illegal pose ${JSON.stringify(p)}`);
    const k = keyOf(p), old = at.get(k);
    if (old) { if (note && !old.note.includes(note)) old.note += (old.note ? '; ' : '') + note; return false; }
    const q = { x: p.x, y: p.y, a: p.a, tag, note: note ?? '' };
    at.set(k, q); poses.push(q);
    return true;
  };
  if (name !== 'vaults') R.spikePoses(def.w).forEach((p, i) => add(p, 'spike16', `spikePoses ${i}`));
  for (const p of handPoses(def)) add(p, 'hand', p.note);
  const search = COLWS.map((c) => JSON.parse(readFileSync(join(HERE, 'build', `search-${name}-${c}.json`), 'utf8')));
  const probe = COLWS.map((c) => JSON.parse(readFileSync(join(HERE, 'build', `probe-${name}-${c}.json`), 'utf8')));
  // the best found of every metric and colw: the probe's where it beat the search (its end value is never below the search's)
  for (const q of probe) for (const metric of Object.keys(TAKE)) add(q.metrics[metric].best, 'worst', `best ${metric} found, colw ${q.colw}`);
  for (const s of search) for (const metric of Object.keys(TAKE)) add(s.best[metric], 'worst', `search.mjs best ${metric}, colw ${s.colw}`);
  for (const s of search) for (const [metric, n] of Object.entries(TAKE)) {
    let got = 0;
    for (const p of s.top[metric]) { if (got === n) break; add(p, 'worst'); got++; }
  }
  const r = rng(0xE100 + li);
  while (poses.length < N_POSES) {
    const [cx, cy] = def.empty[r.int(0, def.empty.length - 1)];
    add({ x: cx * 256 + r.int(0, 255), y: cy * 256 + r.int(0, 255), a: r.int(0, 255) }, 'random');
  }
  if (poses.length !== N_POSES || poses.filter((p) => p.tag === 'random').length < 200) throw new Error(`${name}: the list does not satisfy CONTRACT.md section 4`);
  lines.push(`"${name}": { "w": ${def.w}, "h": ${def.h}, "cellsSha": "${def.sha}", "poses": [\n${poses.map((p) => JSON.stringify(p)).join(',\n')}\n]}`);
  for (const [i, s] of search.entries()) {
    const { top, ...rest } = s, q = probe[i];
    rest.probe = { walkers: q.walkers, kicksPerWalker: q.kicks, exactPoses: q.exactPoses, metrics: Object.fromEntries(Object.entries(q.metrics).map(([k, { top: _, ...v }]) => [k, v])) };
    report[`${name}/${s.colw}`] = rest;
  }
  const by = (t) => poses.filter((p) => p.tag === t).length;
  console.log(`${name}: ${poses.length} poses (spike16 ${by('spike16')}, hand ${by('hand')}, worst ${by('worst')}, random ${by('random')})`);
}
writeFileSync(join(HERE, 'poses.json'), `{ "version": 1, "lists": {\n${lines.join(',\n')}\n}}\n`);
writeFileSync(join(HERE, 'search-report.json'), JSON.stringify(report, null, 1) + '\n');
