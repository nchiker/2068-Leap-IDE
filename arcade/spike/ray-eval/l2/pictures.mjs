#!/usr/bin/env node
"use strict";
// pictures.mjs -- L2's frame sets, swim figures, stills sheet and blind A/B page (the pictures check.mjs verified against the Z80 copies).
//   node arcade/spike/ray-eval/l2/pictures.mjs
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { windowColours } from '../look/lib.mjs';
import { LOOKS } from '../look/looks.mjs';
import { drawSeamWalls } from './ref.mjs';
import { makeSets, swimTable, stills, abPage } from '../l1/pictures-lib.mjs';

const BUILD = join(dirname(fileURLToPath(import.meta.url)), 'build');
const seamLook = (variant) => ({ map, pose, attrs }) => { const b = new Uint8Array(6144); drawSeamWalls(b, map, pose, 4, variant); return windowColours(b, attrs); };
const files = makeSets(BUILD, { v4: LOOKS.v4.frame, 'seam-A': seamLook('A'), 'seam-B': seamLook('B') });
writeFileSync(join(BUILD, 'swim.json'), JSON.stringify(swimTable(files), null, 1));
stills(BUILD, files);
abPage(join(BUILD, 'ab-l2.html'), files, 5209, 2);
