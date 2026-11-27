"use strict";
// S4 sections 3, 4 and 5.5: every variant measured on the win and lose runs and in the forced fight, and its gameplay differences.
//   node measure.mjs > measure-output.txt
import { fmt, maxOf, avg, build, run, isPlay, steady, arenas, fight, FIGHT_TICKS, SCRIPTS, RUN_SCRIPTS, BUDGET } from './lib.mjs';
import { VARIANTS } from './variants.mjs';

const R = {};
for (const [name, v] of Object.entries(VARIANTS)) {
  const res = build(v.src);
  const runs = Object.fromEntries(RUN_SCRIPTS.map((s) => [s.name, run(res, s)]));
  const fights = [];
  for (const A of arenas()) {
    const f = build(fight(v.src, A, v.awake));
    for (const [sn, stick] of Object.entries(SCRIPTS)) fights.push({ key: `${A.name} ${sn}`, ticks: run(f, { ticks: FIGHT_TICKS, stick }) });
  }
  R[name] = { res, runs, fights };
}
const stats = (ticks) => ({ mean: avg(ticks.map((x) => x.frame.tx)), worst: maxOf(ticks.map((x) => x.frame.tx)) });
const part = (ticks, names) => { const v = ticks.map((x) => names.reduce((s, n) => s + (x.frame.procs[n] ?? 0), 0)); return `${fmt(avg(v))} / ${fmt(maxOf(v))}`; };
const sorted = (ticks) => ticks.map((x) => x.t).sort((a, b) => a - b);
const d = (v, o) => (v === o ? '0' : `${v > o ? '+' : ''}${fmt(v - o)}`);
const o = R.orig;

console.log('S4: the variants (TSRun, no contention; PROC FRAME without interrupt time, whole tick with it). Differences in brackets are against orig.\n');
console.log('Size: game code B / game area used B / variables B');
for (const [n, r] of Object.entries(R)) console.log(`  ${n}: ${r.res.usage.code} / ${r.res.usage.gameArea.used} / ${r.res.usage.varBytes}  (${d(r.res.usage.code, o.res.usage.code)} code, ${d(r.res.usage.varBytes, o.res.usage.varBytes)} variables)`);

console.log('\n1. PROC FRAME, play ticks');
console.log('| set | variant | play ticks | mean (diff) | worst (diff) | MOVEEN mean / worst | ENEMIES + MOVEEN mean / worst | SHOOT + HITEN mean / worst |');
console.log('|---|---|---|---|---|---|---|---|');
const sets = [['win run', (r) => r.runs.win.filter(isPlay)], ['lose run', (r) => r.runs.lose.filter(isPlay)], ['both runs', (r) => [...r.runs.win, ...r.runs.lose].filter(isPlay)], ['forced fight', (r) => r.fights.flatMap((f) => f.ticks.filter(isPlay))]];
for (const [label, pick] of sets) {
  const base = stats(pick(o));
  for (const [n, r] of Object.entries(R)) {
    const t = pick(r), s = stats(t);
    console.log(`| ${label} | ${n} | ${t.length} | ${fmt(s.mean)} (${d(Math.round(s.mean), Math.round(base.mean))}) | ${fmt(s.worst)} (${d(s.worst, base.worst)}) | ${part(t, ['PLAY.MOVEEN'])} | ${part(t, ['PLAY.ENEMIES', 'PLAY.MOVEEN'])} | ${part(t, ['PLAY.SHOOT', 'PLAY.HITEN'])} |`);
  }
}

console.log('\n2. Whole tick of the Vaults runs (as arcade-m8-vaults-perf.mjs: the first 3 ticks left out; worst play tick without the first two ticks of the scene)');
console.log('| run | variant | median | 95th | worst play tick | over 234,752 (of them play ticks) | worst ray_render |');
console.log('|---|---|---|---|---|---|---|');
for (const run_ of ['win', 'lose']) for (const [n, r] of Object.entries(R)) {
  const all = r.runs[run_].slice(3), t = sorted(all), st = steady(r.runs[run_]);
  console.log(`| ${run_} | ${n} | ${fmt(t[t.length >> 1])} | ${fmt(t[Math.floor(t.length * 0.95)])} | ${fmt(maxOf(st.map((x) => x.t)))} | ${all.filter((x) => x.t > BUDGET).length} (${st.filter((x) => x.t > BUDGET).length}) | ${fmt(maxOf(all.map((x) => x.render)))} |`);
}

console.log('\n3. The forced fight, whole tick and picture (play ticks)');
console.log('| variant | whole tick median | 95th | worst | over 234,752 | ray_render mean | worst | per tick, mean: wraiths awake | MOVEEN calls | most MOVEEN calls | health lost per 100 ticks |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
for (const [n, r] of Object.entries(R)) {
  const t = r.fights.flatMap((f) => f.ticks.filter(isPlay)), s = sorted(t);
  const awake = t.map((x) => x.ea.filter((e, i) => e && x.eh[i] > 0).length), moves = t.map((x) => x.frame.calls['PLAY.MOVEEN'] ?? 0);
  console.log(`| ${n} | ${fmt(s[s.length >> 1])} | ${fmt(s[Math.floor(s.length * 0.95)])} | ${fmt(s[s.length - 1])} | ${t.filter((x) => x.t > BUDGET).length} of ${t.length} | ${fmt(avg(t.map((x) => x.render)))} | ${fmt(maxOf(t.map((x) => x.render)))} | ${avg(awake).toFixed(2)} | ${avg(moves).toFixed(2)} | ${maxOf(moves)} | ${(100 * t.reduce((a, x) => a + (100 - x.hp), 0) / t.length).toFixed(0)} |`);
}

console.log('\n4. Gameplay on the recorded runs (the same stick input for every variant)');
const keys = ['st', 'hp', 'score', 'kills', 'px', 'py', 'ex', 'ey', 'eh', 'ea'];
for (const run_ of ['win', 'lose']) {
  console.log(`${run_} run`);
  console.log('| variant | first tick whose state differs from orig (what) | first play: ends at tick, how | health at that end / lowest before | touches (health lost / 10) | kills, score at that end | wraiths awake: mean / most | MOVEEN calls a play tick: mean | distance the wraiths moved (cells) |');
  console.log('|---|---|---|---|---|---|---|---|---|');
  for (const [n, r] of Object.entries(R)) {
    const ticks = r.runs[run_], base = o.runs[run_];
    let first = null;
    for (let k = 0; k < ticks.length && !first; k++) { const diff = keys.filter((q) => JSON.stringify(ticks[k][q]) !== JSON.stringify(base[k][q])); if (diff.length) first = `${ticks[k].n} (${diff.join(' ')})`; }
    // the first game: from the first play tick to the first tick whose state is 2 (treasure) or 3 (dead)
    const a = ticks.findIndex(isPlay);
    let b = ticks.findIndex((x, k) => k > a && x.st !== 1);
    const ended = b >= 0;
    if (!ended) b = ticks.length - 1;
    const game = ticks.slice(a, b + 1), play = game.filter(isPlay);
    let lost = 0, dist = 0;
    for (let k = 1; k < game.length; k++) {
      lost += Math.max(0, game[k - 1].hp - game[k].hp);
      for (let i = 0; i < 5; i++) dist += Math.abs(game[k].ex[i] - game[k - 1].ex[i]) + Math.abs(game[k].ey[i] - game[k - 1].ey[i]);
    }
    const awake = play.map((x) => x.ea.filter((e, i) => e && x.eh[i] > 0).length);
    console.log(`| ${n} | ${first ?? 'none'} | ${ticks[b].n}, ${ended ? (ticks[b].st === 2 ? 'treasure' : 'dead') : 'script ends, still playing'} | ${ticks[b].hp} / ${Math.min(...game.map((x) => x.hp))} | ${lost / 10} | ${ticks[b].kills}, ${ticks[b].score} | ${avg(awake).toFixed(2)} / ${maxOf(awake)} | ${avg(play.map((x) => x.frame.calls['PLAY.MOVEEN'] ?? 0)).toFixed(2)} | ${(dist / 256).toFixed(1)} |`);
  }
}

console.log('\n5. Gameplay in the forced fight, script "stand" (the player does not move): ticks of play until a wraith first hurts him, and health lost per 100 ticks');
console.log(`| arena | ${Object.keys(R).join(' | ')} |`);
console.log(`|---|${Object.keys(R).map(() => '---|').join('')}`);
for (const f of o.fights.filter((f) => f.key.endsWith('stand'))) {
  console.log(`| ${f.key} | ${Object.values(R).map((r) => { const t = r.fights.find((g) => g.key === f.key).ticks.filter(isPlay); const k = t.findIndex((x) => x.hp < 100); return `${k < 0 ? 'never' : k}, ${(100 * t.reduce((a, x) => a + (100 - x.hp), 0) / t.length).toFixed(0)}`; }).join(' | ')} |`);
}
