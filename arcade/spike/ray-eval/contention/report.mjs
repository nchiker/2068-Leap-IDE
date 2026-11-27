"use strict";
// Check CONTRACT.md's limits on the saved runs (build/carts) and print the tables.  node report.mjs [fuse] [zesarux]
// Exit 1 when a limit fails for a reported emulator.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD, LISTS, COLWS, VARIANTS, TYPE, CAL_HAND, MODEL, POSES, predictCalC, badPictures } from './lib.mjs';

const emus = process.argv.slice(2).length ? process.argv.slice(2) : ['fuse', 'zesarux'];
const fmt = (v) => Math.round(v).toLocaleString('en-US');
const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const max = (a) => a.reduce((s, v) => Math.max(s, v), -Infinity);
const min = (a) => a.reduce((s, v) => Math.min(s, v), Infinity);
const cartOf = (tag) => JSON.parse(readFileSync(join(BUILD, 'carts', tag, 'cart.json'), 'utf8'));
const load = (tag, name) => JSON.parse(readFileSync(join(BUILD, 'carts', tag, `${name}.json`), 'utf8'));
let anyFail = false;

/** One cartridge on one emulator beside TSRun. */
function look(tag, emu) {
  const cart = cartOf(tag), e = load(tag, emu).samples, ts = load(tag, 'tsrun');
  if (e.length !== cart.nsamples || ts.samples.length !== cart.nsamples) throw new Error(`${tag}: record count`);
  const rows = e.map((s, i) => ({ ...s, ts: ts.samples[i].t, d: s.t - ts.samples[i].t, tsStart: ts.samples[i].start }));
  const of = (t) => rows.filter((x) => x.type === t);
  const ca = of(TYPE.cal_a), cn = of(TYPE.cal_n), cc = of(TYPE.cal_c);
  return {
    cart, rows, ray: of(TYPE.ray), tsFails: ts.fails, bad: badPictures(cart, e),
    calA: ca.filter((x) => x.t !== CAL_HAND).length, calN: cn.filter((x, i) => x.t - ca[i].t !== 400).length,
    calC: cc.map((x) => x.t - predictCalC(MODEL[emu], x.start)), calCd: cc.map((x) => x.d),
    calCw: cc.map((x) => x.t - predictCalC(MODEL[emu], x.start, { reads: false })),
  };
}
const byPose = (ray) => { const m = new Map(); for (const s of ray) { if (!m.has(s.k)) m.set(s.k, []); m.get(s.k).push(s); } return [...m].map(([k, a]) => ({ k, ts: a[0].ts, hi: max(a.map((x) => x.t)), lo: min(a.map((x) => x.t)), mean: avg(a.map((x) => x.t)) })); };

for (const emu of emus) {
  const prefix = emu === 'fuse' ? 'f' : 'z';
  if (!existsSync(join(BUILD, 'carts', `${prefix}-stock-m16-4`, `${emu}.json`))) { console.log(`${emu}: not run`); continue; }
  console.log(`\n================ ${emu} (${MODEL[emu].frame} T frame; an emulator's contention model, not hardware) ================`);
  const all = {};
  let tsBad = 0, ctlBad = 0, ctlN = 0, picBad = 0, picN = 0, calAbad = 0, calNbad = 0, calN = 0;
  const calCerr = [], calCd = [], calCw = [];
  for (const variant of Object.keys(VARIANTS)) for (const list of LISTS) for (const colw of COLWS) {
    const r = look(`${prefix}-${variant}-${list}-${colw}`, emu);
    all[`${variant}/${list}/${colw}`] = r;
    tsBad += r.tsFails.length; picBad += r.bad.length; picN += r.rows.length; calAbad += r.calA; calNbad += r.calN; calN += r.calC.length; calCerr.push(...r.calC); calCd.push(...r.calCd); calCw.push(...r.calCw);
    if (variant === 'uncontended') { const x = r.rows.filter((s) => s.type !== TYPE.cal_c); ctlN += x.length; ctlBad += x.filter((s) => s.d !== 0).length; }
  }
  const lim = (ok, text) => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${text}`); if (!ok) anyFail = true; };
  console.log('Limits of CONTRACT.md section 4:');
  lim(tsBad === 0, `1, 2, 4, 5 on TSRun (harness = E0 per sample, control audit, calibration hand counts, bytes): ${tsBad} failures over 24 cartridges`);
  lim(ctlBad === 0, `3: control (uncontended) equals TSRun: ${ctlN - ctlBad} of ${ctlN} samples with difference 0`);
  lim(calAbad === 0 && calNbad === 0, `4a: cal_a = ${fmt(CAL_HAND)} (${calAbad} wrong) and cal_n - cal_a = 400 (${calNbad} wrong) in 24 cartridges`);
  const cerr = calCerr.filter((v) => v !== 0);
  lim(cerr.length === 0, `4b: cal_c equals the JS prediction in ${calN - cerr.length} of ${calN} samples${cerr.length ? ` (measured - predicted ${min(cerr)} .. ${max(cerr)})` : ''}; its cost over TSRun ${min(calCd)} .. ${max(calCd)} T`);
  if (cerr.length) console.log(`        diagnosis (after the result; not a limit): predicted with the data READS not delayed, ${calCw.filter((v) => v === 0).length} of ${calCw.length} samples are exact`);
  lim(picBad === 0, `5: checksums equal the JS reference: ${picN - picBad} of ${picN} samples`);
  const fault = look(`fault-${prefix}`, emu);
  lim(fault.bad.length === 1 && fault.bad[0] === fault.cart.spec.fault, `5: the fault cartridge: mismatching samples [${fault.bad}], seeded [${fault.cart.spec.fault}]`);
  const r2tag = `${prefix}-stock-m32-4`;
  const a = load(r2tag, emu).samples, b = load(r2tag, `${emu}2`).samples;
  const dt = a.map((s, i) => b[i].t - s.t), ds = a.filter((s, i) => s.start !== b[i].start).length, dp = a.filter((s, i) => s.s1 !== b[i].s1 || s.s2 !== b[i].s2).length;
  lim(a.length === b.length && dp === 0, `6: repeat of ${r2tag}: pictures differ in ${dp} samples; start phase differs in ${ds}; time differs in ${dt.filter((v) => v).length} of ${a.length} (${min(dt)} .. ${max(dt)} T)`);

  console.log(`\nA. stock v4 ray_render against TSRun (${emu === 'fuse' ? 'all 400 poses a list, 8 phases' : 'the subset, 4 phases'}; T)`);
  console.log(`| list | colw | poses | TSRun worst / mean | ${emu} worst / mean | worst: difference | mean: difference | per sample: min / mean / max difference | per pose, spread over phases: mean / max |`);
  console.log('|---|---|---|---|---|---|---|---|---|');
  for (const list of LISTS) for (const colw of COLWS) {
    const r = all[`stock/${list}/${colw}`], p = byPose(r.ray);
    const tw = max(p.map((x) => x.ts)), tm = avg(p.map((x) => x.ts)), ew = max(p.map((x) => x.hi)), em = avg(p.map((x) => x.mean));
    const d = r.ray.map((s) => s.d), pct = (x, y) => `+${fmt(x - y)} (+${(100 * (x - y) / y).toFixed(1)} %)`;
    console.log(`| ${list} | ${colw} | ${p.length} | ${fmt(tw)} / ${fmt(tm)} | ${fmt(ew)} / ${fmt(em)} | ${pct(ew, tw)} | ${pct(em, tm)} | ${fmt(min(d))} / ${fmt(avg(d))} / ${fmt(max(d))} (ratio ${min(r.ray.map((s) => 100 * s.d / s.ts)).toFixed(1)} .. ${max(r.ray.map((s) => 100 * s.d / s.ts)).toFixed(1)} %) | ${fmt(avg(p.map((x) => x.hi - x.lo)))} / ${fmt(max(p.map((x) => x.hi - x.lo)))} |`);
  }
  console.log('\nB. The worst pose of each list: on TSRun and under the model');
  console.log('| list | colw | TSRun worst pose (E0 index): TSRun T, model worst phase | model worst pose: TSRun T, model T |');
  console.log('|---|---|---|---|');
  for (const list of LISTS) for (const colw of COLWS) {
    const p = byPose(all[`stock/${list}/${colw}`].ray), tw = p.reduce((m, x) => (x.ts > m.ts ? x : m)), ew = p.reduce((m, x) => (x.hi > m.hi ? x : m));
    const sh = (x) => { const q = POSES[list].poses[x.k]; return `#${x.k} (${q.x}, ${q.y}, ${q.a})`; };
    console.log(`| ${list} | ${colw} | ${sh(tw)}: ${fmt(tw.ts)}, ${fmt(tw.hi)} | ${sh(ew)}: ${fmt(ew.ts)}, ${fmt(ew.hi)} |`);
  }
  console.log('\nC. Attribution: mean difference from TSRun per sample (T) with part of the contended memory moved out (max in brackets)');
  console.log('| list | colw | stock | code-moved (only screen writes contended) | screen-moved (only RAY_RAM contended) | uncontended |');
  console.log('|---|---|---|---|---|---|');
  for (const list of LISTS) for (const colw of COLWS) console.log(`| ${list} | ${colw} | ${Object.keys(VARIANTS).sort((x, y) => ['stock', 'code-moved', 'screen-moved', 'uncontended'].indexOf(x) - ['stock', 'code-moved', 'screen-moved', 'uncontended'].indexOf(y)).map((v) => { const d = all[`${v}/${list}/${colw}`].ray.map((s) => s.d); return `${fmt(avg(d))} (${fmt(max(d))})`; }).join(' | ')} |`);

  if (emu === 'fuse' && existsSync(join(BUILD, 'carts', 'w64-stock-m16-4', 'fuse.json'))) {
    console.log('\nD. 64 phases: the TSRun worst-total pose of each list (stock; the control beside it)');
    console.log('| list | colw | TSRun T | fuse min / mean / max over 64 phases | max over the 8 phases of table B | control samples differing from TSRun | checks (cal_c prediction errors, bad pictures, TSRun) |');
    console.log('|---|---|---|---|---|---|---|');
    for (const list of LISTS) for (const colw of COLWS) {
      const s = look(`w64-stock-${list}-${colw}`, emu), u = look(`w64-uncontended-${list}-${colw}`, emu), t = s.ray.map((x) => x.t);
      const eight = byPose(all[`stock/${list}/${colw}`].ray).find((x) => x.k === s.ray[0].k);
      const errs = [...s.calC, ...u.calC].filter((v) => v).length, bad = s.bad.length + u.bad.length, tsf = s.tsFails.length + u.tsFails.length;
      const ctl = u.ray.filter((x) => x.d !== 0).length;
      if (errs || bad || tsf || ctl) anyFail = true;
      console.log(`| ${list} | ${colw} | ${fmt(s.ray[0].ts)} | ${fmt(min(t))} / ${fmt(avg(t))} / ${fmt(max(t))} | ${fmt(eight.hi)} | ${ctl} of ${u.ray.length} | ${errs}, ${bad}, ${tsf} |`);
    }
  }
}
process.exit(anyFail ? 1 : 0);
