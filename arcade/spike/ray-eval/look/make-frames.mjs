#!/usr/bin/env node
"use strict";
// make-frames.mjs -- frame sets (build/frames/<name>.frames.json) of looks over the stored walk and the still poses.
//   node make-frames.mjs [name ...]                 the looks of looks.mjs (all of them without names)
//   node make-frames.mjs --module other.mjs [name]  the LOOKS another module exports
// A Z80 spike that has real pictures writes the same format with writeFrameSet (lib.mjs): windowColours() of its display file, one frame per walk
// row (walk.json, with the row's map) and one per stillPoses().
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BUILD, loadWalk, stillPoses, viewAttrs, geometry, writeFrameSet } from './lib.mjs';

const args = process.argv.slice(2);
let module = './looks.mjs';
const at = args.indexOf('--module');
if (at >= 0) { module = pathToFileURL(resolve(args[at + 1])).href; args.splice(at, 2); }
const { LOOKS } = await import(module);
const walk = loadWalk(), attrs = viewAttrs(walk.attrs);
for (const name of args.length ? args : Object.keys(LOOKS)) {
  const look = LOOKS[name];
  if (!look) throw new Error(`no look "${name}" (there are: ${Object.keys(LOOKS).join(', ')})`);
  const colw = look.colw ?? 4;
  const draw = (p) => look.frame({ map: p.map, pose: p, geo: geometry(p.map, p, colw), attrs });
  const file = join(BUILD, 'frames', `${name}.frames.json`);
  writeFrameSet(file, { name, colw, walkSha: walk.sha, walks: Object.fromEntries(Object.entries(walk.walks).map(([k, rows]) => [k, rows.map(draw)])),
    stills: stillPoses(walk).map((p) => ({ name: p.name, frame: draw(p) })) });
  console.log(file);
}
