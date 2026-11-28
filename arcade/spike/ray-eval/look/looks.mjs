"use strict";
// looks.mjs -- the looks of CONTRACT sections 5 and 6.  A look is { colw, title, frame({ map, pose, geo, attrs }) -> 12,288 window colours }.
// A later experiment adds its own look here, or in its own module that exports LOOKS (make-frames.mjs --module file.mjs).
import { paintWalls, windowColours, mulberry32 } from './lib.mjs';
import { drawWalls, PAT } from '../../../../src/tools/raycast-ref.js';

/** v (CONTRACT section 5): the pixel row's signed height on the wall, negative above the horizon, in half wall heights. */
const vOf = (ray, r) => (r < 48 ? -1 : 1) * ((r >= 48 ? r - 48 : 47 - r) + 0.5) / ray.ht;
const rnd = mulberry32(0x5EED);
const NOISE = Uint8Array.from({ length: 128 * 96 }, () => (rnd() < 0.5 ? 1 : 0));

export const LOOKS = {
  v4: { colw: 4, title: 'v4 as it is (screen-fixed dither patterns)',
    frame: ({ geo, attrs }) => { const bitmap = new Uint8Array(6144); drawWalls(bitmap, geo.cast, PAT); return windowColours(bitmap, attrs); } },
  solid: { colw: 4, title: 'S1 solid walls', frame: ({ geo, attrs }) => paintWalls(geo, attrs, () => 1) },
  anchored: { colw: 4, title: 'S2 checker fixed to the wall',
    frame: ({ geo, attrs }) => paintWalls(geo, attrs, (j, s, r) => (Math.floor(2 * geo.rays[j].u) + Math.floor(2 * (vOf(geo.rays[j], r) + 1))) & 1) },
  noise: { colw: 4, title: 'S3 random noise fixed to the screen', frame: ({ geo, attrs }) => paintWalls(geo, attrs, (j, s, r) => NOISE[r * 128 + j * geo.colw + s]) },
  screencheck: { colw: 4, title: 'D1 checker fixed to the screen (diagnostic)',
    frame: ({ geo, attrs }) => paintWalls(geo, attrs, (j, s, r) => (Math.floor((j * geo.colw + s) / 16) + Math.floor(r / 12)) & 1) },
};
