"use strict";
// pictures-lib.mjs -- shared by L1 and L2: frame sets (JS pictures, each look verified bit for bit against its Z80 copy by check.mjs), the swim
// figures, the labelled stills sheet (stills.mjs of the E0 look tools) and a blind A/B page with only the trials "v4 against a candidate"
// (ab-page.mjs's page, its other trials removed).  Everything goes into the experiment's build/ folder.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { loadWalk, stillPoses, viewAttrs, geometry, walkGeometry, writeFrameSet, readFrameSet, swim, sha } from '../look/lib.mjs';
import { buildPage } from '../look/ab-page.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const KEY = 'ray-eval-look';

/** looks: { name: frame({ map, pose, geo, attrs }) -> 12,288 colours } with 'v4' first.  -> frame set file names by look. */
export function makeSets(build, looks) {
  const walk = loadWalk(), attrs = viewAttrs(walk.attrs), geos = new Map(), files = {};
  const geoOf = (p) => { let g = geos.get(p); if (!g) { g = geometry(p.map, p, 4); geos.set(p, g); } return g; };
  const stills = stillPoses(walk);
  for (const [name, frame] of Object.entries(looks)) {
    const draw = (p) => frame({ map: p.map, pose: p, geo: geoOf(p), attrs });
    files[name] = join(build, 'frames', `${name}.frames.json`);
    writeFrameSet(files[name], { name, colw: 4, walkSha: walk.sha, walks: Object.fromEntries(Object.entries(walk.walks).map(([k, rows]) => [k, rows.map(draw)])),
      stills: stills.map((p) => ({ name: p.name, frame: draw(p) })) });
  }
  return files;
}
export function swimTable(files) {
  const walk = loadWalk(), geos = Object.fromEntries(Object.entries(walk.walks).map(([k, rows]) => [k, walkGeometry(rows, 4)])), out = {};
  console.log('| look | win moving swim % | win turn | win walk-only | lose moving | win moving flicker % |');
  console.log('|---|---|---|---|---|---|');
  for (const [name, f] of Object.entries(files)) {
    const set = readFrameSet(f, walk);
    const r = Object.fromEntries(Object.entries(set.walks).map(([w, frames]) => [w, swim(walk.walks[w], geos[w], frames)]));
    out[name] = r;
    console.log(`| ${name} | ${r.win.moving.swim.toFixed(2)} | ${r.win.turn.swim.toFixed(2)} | ${r.win.walk.swim.toFixed(2)} | ${r.lose.moving.swim.toFixed(2)} | ${r.win.moving.flicker.toFixed(2)} |`);
  }
  return out;
}
export function stills(build, files) {
  const out = join(build, 'stills');
  execFileSync('node', [join(HERE, '../look/stills.mjs'), '--out', out, ...Object.values(files)], { stdio: 'inherit' });
  return out;
}
/** A blind page with the trials of v4 against every other look, `repeats` times. */
export function abPage(file, files, seed, repeats = 2) {
  const walk = loadWalk(), sets = Object.values(files).map((f) => readFrameSet(f, walk));
  const page = buildPage({ seed, repeats, sets, walk });
  const m = page.html.match(/^const DATA = (.*);\nconst SECRET = "([^"]*)";$/m);
  if (!m) throw new Error('the page of ab-page.mjs has another shape');
  const data = JSON.parse(m[1]);
  const secret = JSON.parse(Buffer.from(Buffer.from(m[2], 'base64').map((b, i) => b ^ KEY.charCodeAt(i % KEY.length))).toString());
  const v4 = secret.looks.findIndex((x) => x.name === 'v4');
  if (v4 < 0) throw new Error('no v4 set');
  data.trials = data.trials.filter((t) => t.includes(v4));
  if (data.trials.length !== (sets.length - 1) * repeats) throw new Error('unexpected trial count');
  data.digest = sha(JSON.stringify([m[2], data.trials])).slice(0, 16);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, page.html.replace(m[1], () => JSON.stringify(data)));
  console.log(`${file}: ${data.trials.length} trials (v4 against each of ${sets.length - 1} candidates, ${repeats} times), page ${data.digest}`);
}
