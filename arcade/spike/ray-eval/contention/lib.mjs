"use strict";
// Shared code of the contention spike (CONTRACT.md): the runtime variants, the timing cartridge, the JS reference checksum, the models
// of section 1 (for the calibration's prediction), and the record format of a run.
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { R, mapDef, LISTS, COLWS } from '../e0/lib.mjs';
import { readSyms, linkGame, dckOf, RUNTIME_DIR } from '../../../tools/build-runtime-v4.mjs';
export { R, mapDef, LISTS, COLWS };

export const HERE = dirname(fileURLToPath(import.meta.url));
export const BUILD = join(HERE, 'build');
export const ROOT = join(HERE, '../../../..');
export const POSES = JSON.parse(readFileSync(join(HERE, '../e0/poses.json'), 'utf8')).lists;
export const CAL_HAND = 95470;                  // cal_a, T of the routine including its RET (CONTRACT 4a)
export const TYPE = { ray: 1, cal_a: 2, cal_n: 3, cal_c: 4 };

// ---- the runtime variants -------------------------------------------------------------------------------------------------------
const CODE = [['layout.inc', /^(RAY_RAM\s+EQU )\$5B00/m, '$1$$B800'], ['layout.inc', /^(RAY_RAM_LIMIT\s+EQU )\$6000/m, '$1$$BF00']];
const SCREEN = [['ray.asm', /^(LBH0\s+EQU )\$48/m, '$1$$A8'], ['ray.asm', /^(UBH0\s+EQU )\$4F/m, '$1$$AF']];
export const VARIANTS = {
  stock: { edits: [], f4: 0x33, screenMoved: false },
  uncontended: { edits: [...CODE, ...SCREEN], f4: 0x13, screenMoved: true },
  'code-moved': { edits: CODE, f4: 0x13, screenMoved: false },
  'screen-moved': { edits: SCREEN, f4: 0x13, screenMoved: true },
};
const sjasm = (args, cwd) => {
  try { execFileSync('sjasmplus', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { throw new Error('sjasmplus failed:\n' + (e.stdout || '') + (e.stderr || '')); }
};
const rts = new Map();
/** Build a variant of runtime v4 in build/rt-<name>/.  -> { img, syms, dir, changed: bytes of chunks 0-1 that differ from arcade/build/v4 } */
export function variantRuntime(name) {
  if (rts.has(name)) return rts.get(name);
  const dir = join(BUILD, `rt-${name}`), src = join(dir, 'src');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  cpSync(RUNTIME_DIR, src, { recursive: true });
  for (const [file, re, to] of VARIANTS[name].edits) {
    const p = join(src, file), s = readFileSync(p, 'utf8');
    if ((s.match(new RegExp(re.source, 'gm')) || []).length !== 1) throw new Error(`${name}: ${re} does not match exactly once in ${file}`);
    writeFileSync(p, s.replace(re, to));
  }
  sjasm(['--nologo', `--sym=${join(dir, 'runtime.sym')}`, `-I${src}`, join(src, 'runtime.asm')], dir);
  const img = new Uint8Array(readFileSync(join(dir, 'mem.bin'))), all = readSyms(join(dir, 'runtime.sym'));
  const prod = new Uint8Array(readFileSync(join(ROOT, 'arcade/build/v4/runtime.bin')));
  let changed = 0;
  for (let a = 0; a < 0x4000; a++) if (img[a] !== prod[a]) changed++;
  if (!VARIANTS[name].edits.length && changed) throw new Error(`stock differs from arcade/build/v4/runtime.bin in ${changed} bytes`);
  const inc = Object.entries(all).filter(([k]) => !k.includes('.') && !/^M_\w+_[SE]$/.test(k)).map(([k, v]) => `${k} EQU $${v.toString(16).toUpperCase()}`);
  writeFileSync(join(dir, 'runtime.inc'), inc.join('\n') + '\n');
  const rt = { img, syms: all, dir, changed };
  rts.set(name, rt);
  return rt;
}

// ---- the cartridge ----------------------------------------------------------------------------------------------------------------
const db = (bytes) => { const o = []; for (let i = 0; i < bytes.length; i += 24) o.push('    DB ' + Array.from(bytes.slice(i, i + 24)).join(',')); return o.join('\n'); };
/** Delay-loop counts of `n` phases spread over a frame of frameT T (the loop is 26 T a pass). */
export const phaseCounts = (n, frameT) => Array.from({ length: n }, (_, i) => 1 + Math.floor((i * frameT) / n / 26));

/**
 * Build a timing cartridge.  spec: { variant, list, colw, idx: [pose indices of the E0 list], nphase, frameT, fault: sample number or -1,
 * tag }.  -> { dck path, marks: { MSTART, MEND, MSUM, MDONE }, records: [{ type, k (E0 pose index or null), pose, file }], spec }
 */
export function buildCart(spec) {
  const { variant, list, colw, idx, nphase, frameT, fault = -1 } = spec;
  const V = VARIANTS[variant], rt = variantRuntime(variant), def = mapDef(list);
  const dir = join(BUILD, 'carts', spec.tag);
  mkdirSync(dir, { recursive: true });
  const records = [{ type: TYPE.cal_a }, { type: TYPE.cal_n }, { type: TYPE.cal_c }].map((r) => ({ ...r, k: null, pose: { x: 0, y: 0, a: 0 }, file: 0 }));
  for (const k of idx) records.push({ type: TYPE.ray, k, pose: POSES[list].poses[k], file: V.screenMoved ? 0 : k & 1 });
  writeFileSync(join(dir, 'defs.inc'), [`F4VAL EQU ${V.f4}`, `SCREEN_MOVED EQU ${V.screenMoved ? 1 : 0}`, `NPHASE EQU ${nphase}`, `NRAYS EQU ${128 / colw}`,
    `FAULT_SAMPLE EQU ${fault < 0 ? 0xFFFF : fault}`, `FAULT_OFF EQU ${R.rowAddr(96) + 12}`].join('\n') + '\n');
  const rows = Array.from({ length: 96 }, (_, r) => R.rowAddr(48 + r) + 8);
  writeFileSync(join(dir, 'data.inc'), [
    'view_desc:', `    DB ${colw}, ${def.w}, ${def.h}, $47, $4F`, '    DW rle, 0', '    DB 0',
    'phases:', '    DW ' + phaseCounts(nphase, frameT).join(','),
    'rows:', ...rows.map((v) => `    DW ${v}`),
    'rle:', db(R.rleEncode(def.cells)),
    'poses:', ...records.map((r) => db([r.type, r.pose.x & 255, r.pose.x >> 8, r.pose.y & 255, r.pose.y >> 8, r.pose.a & 255, r.file])), '    DB 0',
  ].join('\n') + '\n');
  sjasm(['--nologo', `--sym=${join(dir, 'game.sym')}`, `-I${dir}`, `-I${rt.dir}`, join(HERE, 'harness.asm')], dir);
  const game = new Uint8Array(readFileSync(join(dir, 'game.bin'))), gs = readSyms(join(dir, 'game.sym'));
  const dck = join(dir, 'cart.dck');
  writeFileSync(dck, dckOf(linkGame(rt.img, game)));
  const marks = Object.fromEntries(['MSTART', 'MEND', 'MSUM', 'MDONE'].map((k) => [k, gs[k]]));
  const out = { dck, dir, marks, records, spec, nsamples: records.length * nphase, rtSyms: rt.syms };
  writeFileSync(join(dir, 'cart.json'), JSON.stringify({ dck, dir, marks, records, spec, nsamples: out.nsamples }));
  return out;
}

// ---- the JS reference's checksum ------------------------------------------------------------------------------------------------
const sums = new Map();
/** The checksum the harness takes after a correct render: [s1, s2]. */
export function refSum(list, colw, k) {
  const key = `${list}/${colw}/${k}`;
  if (sums.has(key)) return sums.get(key);
  const def = mapDef(list), cast = R.castFrame(def.map, POSES[list].poses[k], colw), bm = new Uint8Array(6144);
  R.drawWalls(bm, cast);
  let s1 = 0, s2 = 0;
  const add = (b) => { s1 = (s1 + b) & 0xFFFF; s2 = (s2 + s1) & 0xFFFF; };
  for (let r = 0; r < 96; r++) for (let c = 0; c < 16; c++) add(bm[R.rowAddr(48 + r) + 8 + c]);
  const N = 128 / colw;
  for (const f of [(i) => cast.hh[i], (i) => cast.pi[i], (i) => cast.dist[i] & 255, (i) => cast.dist[i] >> 8]) for (let i = 0; i < N; i++) add(f(i));
  const v = [s1, s2];
  sums.set(key, v);
  return v;
}

// ---- the models of CONTRACT.md section 1, for the calibration's prediction ----------------------------------------------------
export const MODEL = { fuse: { frame: 58688, first: 9168 }, zesarux: { frame: 69888, first: 14335 } };
const PATTERN = [6, 5, 4, 3, 2, 1, 0, 0];
export function delayAt(model, t) {
  const rel = (t % model.frame) - model.first;
  return rel >= 0 && Math.floor(rel / 224) < 192 && rel % 224 < 128 ? PATTERN[rel % 8] : 0;
}
/** cal_c's T (routine with RET) when MSTART is at `start` T after the interrupt: only its 6,144 data accesses are contended. */
export function predictCalC(model, start, { reads = true } = {}) {    // reads: false = the post-hoc diagnosis of ZEsarUX (report-zesarux.txt), not a limit
  let t = start + 21;                            // CALL call_hl, JP (HL): stack and code uncontended
  const t0 = t;
  const data = () => { t += delayAt(model, t) + 3; };
  const read = reads ? data : () => { t += 3; };
  t += 10 + 7;
  for (let o = 12; o > 0; o--) {
    t += 7;
    for (let i = 256; i > 0; i--) { t += 4; read(); t += 4; data(); t += 4; t += i > 1 ? 13 : 8; }
    t += 4 + (o > 1 ? 12 : 7);
  }
  return t + 10 - t0;
}

// ---- samples ----------------------------------------------------------------------------------------------------------------------
/** Check a run's samples [{ start, t, s1, s2 }] (in table order) against the cartridge's records: adds type, k, phase. */
export function labelSamples(cart, samples) {
  if (samples.length !== cart.nsamples) throw new Error(`${cart.spec.tag}: ${samples.length} samples, expected ${cart.nsamples}`);
  return samples.map((s, i) => { const r = cart.records[Math.floor(i / cart.spec.nphase)]; return { ...s, i, type: r.type, k: r.k, phase: i % cart.spec.nphase }; });
}
/** Indices of the samples whose checksum differs from the reference. */
export function badPictures(cart, samples) {
  const bad = [];
  for (const s of samples) {
    const want = s.type === TYPE.ray ? refSum(cart.spec.list, cart.spec.colw, s.k) : [s.type, 0];
    if (s.s1 !== want[0] || s.s2 !== want[1]) bad.push(s.i);
  }
  return bad;
}
