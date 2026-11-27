"use strict";
// Run one timing cartridge on TSRun (single step): times, checksums, the byte compare of the window and ray arrays, E0's renderAt on the
// stock runtime as the expected T, and the access audit of the timed windows (CONTRACT.md limits 1, 2, 4, 5).
//   node tsrun.mjs CART_DIR        -> CART_DIR/tsrun.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { R, POSES, TYPE, VARIANTS, CAL_HAND, mapDef, labelSamples, badPictures } from './lib.mjs';
import { machine } from '../e0/lib.mjs';

const dir = process.argv[2];
const cart = JSON.parse(readFileSync(join(dir, 'cart.json'), 'utf8'));
const { list, colw, variant, fault = -1 } = cart.spec, V = VARIANTS[variant], N = 128 / colw;
const { MSTART, MEND, MSUM, MDONE } = cart.marks;

// E0's figure per pose, on the stock production build of v4, cold (e0/lib.mjs)
const def = mapDef(list), E = machine(def, colw), e0t = new Map();
for (const r of cart.records) if (r.type === TYPE.ray && !e0t.has(r.k)) { E.cold(POSES[list].poses[r.k]); e0t.set(r.k, R.renderAt(E.m, E.S, POSES[list].poses[r.k], r.k & 1).t); }

const m = R.newMachine(new Uint8Array(readFileSync(cart.dck))), cpu = m.cpu, bus = m.bus;
let timed = false, contended = 0, io = 0, accesses = 0, contendedFetchOrData = { code: 0, ramcode: 0, screen: 0 };
for (const name of ['read', 'write']) {
  const f = bus[name];
  bus[name] = (a, v) => {
    if (timed) {
      accesses++;
      const x = a & 0xFFFF;
      if (x >= 0x4000 && x < 0x8000) { contended++; if (x >= 0x5B00 && x < 0x6000) contendedFetchOrData.ramcode++; else contendedFetchOrData.screen++; }
    }
    return f(a, v);
  };
}
for (const name of ['ioRead', 'ioWrite']) { const f = bus[name]; bus[name] = (a, v) => { if (timed) io++; return f(a, v); }; }

const samples = [], byteBad = [], audit = [];
let entered = false, start = 0, frameAt = 0, cur = null, steps = 0;
const limit = cart.nsamples * 400000 + 3e7;
let done = false;
while (!done) {
  const end = m.frameStart + R.FRAME_T;
  while (m.tstates < end) {
    const pc = cpu.pc;
    if (pc === MSTART) { entered = true; cur = { start: m.tstates - m.frameStart, t0: m.tstates, i: cpu.i }; timed = true; contended = 0; io = 0; accesses = 0; contendedFetchOrData = { code: 0, ramcode: 0, screen: 0 }; }
    else if (pc === MEND && timed) {
      timed = false;
      cur.t = m.tstates - cur.t0 - 21;
      const rec = cart.records[Math.floor(samples.length / cart.spec.nphase)];
      audit.push({ type: rec.type, accesses, contended, io, ramcode: contendedFetchOrData.ramcode, screen: contendedFetchOrData.screen, i: cur.i });
    } else if (pc === MSUM && cur) {
      const rec = cart.records[Math.floor(samples.length / cart.spec.nphase)];      // here: after the seeded fault, so the compare sees it
      if (rec.type === TYPE.ray) {                         // the window and the ray arrays byte for byte
        const ref = R.castFrame(def.map, POSES[list].poses[rec.k], colw), exp = new Uint8Array(6144);
        R.drawWalls(exp, ref);
        const base = V.screenMoved ? 0xA000 : (rec.file ? 0x6000 : 0x4000);
        let n = 0;
        for (let row = 0; row < 96; row++) for (let c = 0; c < 16; c++) { const o = R.rowAddr(48 + row) + 8 + c; if (bus.read(base + o) !== exp[o]) n++; }
        const got = R.rayArrays(m, E.S, N);
        for (const [k, a] of [['hh', ref.hh], ['pi', ref.pi], ['dist', ref.dist]]) for (let j = 0; j < N; j++) if (got[k][j] !== a[j]) n++;
        if (n) byteBad.push({ sample: samples.length, k: rec.k, bytes: n });
      }
      samples.push({ start: cur.start, t: cur.t, s1: cpu.h << 8 | cpu.l, s2: cpu.d << 8 | cpu.e }); cur = null; }
    else if (pc === MDONE) { done = true; break; }
    if (cpu.halted) break;
    R.Z.runZ80(cpu, bus, 1, m);
    if (++steps > limit) throw new Error(`did not finish (${samples.length} samples, entered ${entered}, pc $${pc.toString(16)})`);
  }
  if (!done) R.M.runFrame(m);
  if (++frameAt > cart.nsamples * 12 + 1000) throw new Error(`did not finish in ${frameAt} frames (${samples.length} samples)`);
}
const lab = labelSamples(cart, samples);
const fails = [];
// limit 1 (harness = E0) and 4a / 4b on TSRun
const e0bad = lab.filter((s) => s.type === TYPE.ray && s.t !== e0t.get(s.k));
if (e0bad.length) fails.push(`limit 1: ${e0bad.length} ray samples differ from E0's T; first: sample ${e0bad[0].i} ${e0bad[0].t} against ${e0t.get(e0bad[0].k)}`);
for (const s of lab) {
  const want = s.type === TYPE.cal_a || s.type === TYPE.cal_c ? CAL_HAND : s.type === TYPE.cal_n ? CAL_HAND + 400 : null;
  if (want !== null && s.t !== want) fails.push(`limit 4: calibration ${s.type} sample ${s.i}: ${s.t}, hand count ${want}`);
}
// limit 2 (cal_c is contended by definition, so the audit's condition is on every other sample)
const ray = audit.filter((a) => a.type === TYPE.ray), cals = audit.filter((a) => a.type === TYPE.cal_a || a.type === TYPE.cal_n);
const sum = (a, k) => a.reduce((s, x) => s + x[k], 0);
if (variant === 'uncontended' && (sum(ray, 'contended') || sum(cals, 'contended') || sum(audit, 'io'))) fails.push(`limit 2: the control touched $4000-$7FFF ${sum(ray, 'contended') + sum(cals, 'contended')} times, ${sum(audit, 'io')} I/O`);
if (variant === 'stock' && !(sum(ray, 'contended') > 0)) fails.push('limit 2: the audit saw no contended access in stock (the audit is blind)');
if (sum(audit, 'io')) fails.push(`I/O inside a timed window: ${sum(audit, 'io')}`);
if (audit.some((a) => a.i >= 0x40 && a.i < 0x80)) fails.push('I register in $40-$7F: internal cycles with IR on the bus would be contended');
const bad = badPictures(cart, lab);
const wantBad = fault >= 0 ? [fault] : [];
if (JSON.stringify(bad) !== JSON.stringify(wantBad)) fails.push(`limit 5: checksum mismatches at samples [${bad.slice(0, 10)}] (${bad.length}), expected [${wantBad}]`);
if (byteBad.length !== (fault >= 0 ? 1 : 0)) fails.push(`limit 5: byte compare mismatches in ${byteBad.length} samples: ${JSON.stringify(byteBad.slice(0, 3))}`);
const audited = { raySamples: ray.length, meanAccesses: sum(ray, 'accesses') / (ray.length || 1), meanContendedRamCode: sum(ray, 'ramcode') / (ray.length || 1),
  meanContendedScreen: sum(ray, 'screen') / (ray.length || 1), io: sum(audit, 'io'), I: [...new Set(audit.map((a) => a.i))] };
writeFileSync(join(dir, 'tsrun.json'), JSON.stringify({ samples: lab, badPictures: bad, byteBad, audited, fails }));
console.log(`${cart.spec.tag} tsrun: ${lab.length} samples, ${fails.length ? 'FAIL\n  ' + fails.slice(0, 8).join('\n  ') : 'ok'}  ${JSON.stringify(audited)}`);
process.exit(fails.length ? 1 : 0);
