"use strict";
// S4 sections 1 and 2: PROC FRAME of the unchanged vaults.arc by PROC, on the win and lose runs and in the forced fight.  Exit 1 when a
// check fails.      node profile.mjs > profile-output.txt
import { fmt, maxOf, avg, build, profile, VAULTS_SRC, run, isPlay, arenas, fight, FIGHT_TICKS, SCRIPTS, RUN_SCRIPTS } from './lib.mjs';

let failed = 0;
const check = (ok, text) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`); if (!ok) failed++; };
const res = build(VAULTS_SRC);
console.log('S4 profile of the unchanged vaults.arc (production compiler and runtime v4, TSRun, interrupt time excluded, no contention)\n');

function table(title, ticks, key = 'procs') {
  const names = [...new Set(ticks.flatMap((x) => Object.keys(x.frame[key])))];
  const rows = names.map((n) => ({ n, v: ticks.map((x) => x.frame[key][n] ?? 0), calls: ticks.map((x) => x.frame.calls[n] ?? 0) })).sort((a, b) => avg(b.v) - avg(a.v));
  const tx = ticks.map((x) => x.frame.tx);
  const worst = ticks.reduce((b, x) => (x.frame.tx > b.frame.tx ? x : b));
  console.log(`${title}: ${ticks.length} ticks.  PROC FRAME mean ${fmt(avg(tx))}, worst ${fmt(maxOf(tx))} (tick ${worst.n})`);
  console.log(`| ${key === 'procs' ? 'PROC (exclusive)' : 'runtime routine'} | mean T | worst T | in the worst tick | ticks it runs${key === 'procs' ? ' | most calls in a tick' : ''} |`);
  console.log(`|---|---|---|---|---|${key === 'procs' ? '---|' : ''}`);
  for (const r of rows) if (key === 'procs' || avg(r.v) >= 200) console.log(`| ${r.n} | ${fmt(avg(r.v))} | ${fmt(maxOf(r.v))} | ${fmt(worst.frame[key][r.n] ?? 0)} | ${r.v.filter((v) => v).length}${key === 'procs' ? ` | ${maxOf(r.calls)}` : ''} |`);
  console.log('');
}

const runsPlay = [];
for (const s of RUN_SCRIPTS) {
  const ticks = run(res, s);
  const ref = profile(VAULTS_SRC, { ticks: s.ticks, stick: s.stick }).ticks;
  const sumBad = ticks.filter((x) => x.frame && Object.values(x.frame.procs).reduce((a, v) => a + v, 0) !== x.frame.tx).length;
  const refBad = ticks.filter((x, k) => (x.frame?.tx ?? -1) !== (ref[k].logic?.tx ?? -1) || x.t !== ref[k].t).length;
  check(sumBad === 0 && refBad === 0, `${s.name}: the PROC parts sum to PROC FRAME on every tick (${sumBad} bad); PROC FRAME and the whole tick equal arcade-m8-vaults-perf.mjs's on every tick (${refBad} differ)`);
  const play = ticks.filter(isPlay), rest = ticks.filter((x) => x.frame && !isPlay(x));
  table(`${s.name} run, play ticks`, play);
  table(`${s.name} run, play ticks, by runtime routine (200 T mean and more)`, play, 'rts');
  console.log(`${s.name} run, the other ${rest.length} ticks (title, demo, end screens, scene changes): PROC FRAME mean ${fmt(avg(rest.map((x) => x.frame.tx)))}, worst ${fmt(maxOf(rest.map((x) => x.frame.tx)))}`);
  console.log(`  the five costliest: ${[...rest].sort((a, b) => b.frame.tx - a.frame.tx).slice(0, 5).map((x) => `tick ${x.n} ${fmt(x.frame.tx)} (scene ${x.sceneIn} -> ${x.scene}, st ${x.stIn} -> ${x.st})`).join(', ')}\n`);
  runsPlay.push(...play);
}
const all = RUN_SCRIPTS.length;
table(`both runs (${all}), play ticks`, runsPlay);

console.log('---- the forced fight (FIGHT: five wraiths awake from the start, health and wraiths restored every tick) ----');
const fightTicks = [], per = [];
for (const A of arenas()) {
  const f = build(fight(VAULTS_SRC, A));
  for (const [sn, stick] of Object.entries(SCRIPTS)) {
    const ticks = run(f, { ticks: FIGHT_TICKS, stick }).filter((x) => isPlay(x));
    const bad = ticks.filter((x) => Object.values(x.frame.procs).reduce((a, v) => a + v, 0) !== x.frame.tx).length;
    if (bad) check(false, `${A.name} ${sn}: ${bad} ticks whose parts do not sum`);
    per.push({ A, sn, ticks });
    fightTicks.push(...ticks.map((x) => ({ ...x, where: `${A.name}/${sn}` })));
  }
}
for (const A of arenas()) console.log(`arena ${A.name}: player (${A.x}, ${A.y}) angle ${A.angle}; posts ${A.posts.map((p) => `(${p[0]}, ${p[1]})`).join(' ')}`);
console.log('\n| arena / script | play ticks | PROC FRAME mean | worst | whole tick median | worst | over 234,752 | ray_render worst | health lost per 100 ticks |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (const { A, sn, ticks } of per) {
  const t = ticks.map((x) => x.t).sort((a, b) => a - b), lost = ticks.reduce((s, x) => s + (100 - x.hp), 0);
  console.log(`| ${A.name} ${sn} | ${ticks.length} | ${fmt(avg(ticks.map((x) => x.frame.tx)))} | ${fmt(maxOf(ticks.map((x) => x.frame.tx)))} | ${fmt(t[t.length >> 1])} | ${fmt(t[t.length - 1])} | ${ticks.filter((x) => x.t > 234752).length} | ${fmt(maxOf(ticks.map((x) => x.render)))} | ${(100 * lost / ticks.length).toFixed(0)} |`);
}
console.log('');
table('the whole fight set', fightTicks);
table('the whole fight set, by runtime routine (200 T mean and more)', fightTicks, 'rts');
const w = fightTicks.reduce((b, x) => (x.frame.tx > b.frame.tx ? x : b));
console.log(`the worst fight tick: ${w.where} tick ${w.n}: ${JSON.stringify(w.frame.calls)}`);
console.log(failed ? `\nFAIL: ${failed} checks` : '\nPASS: every check');
process.exit(failed ? 1 : 0);
