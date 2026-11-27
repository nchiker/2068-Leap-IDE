#!/usr/bin/env node
"use strict";
// check-ab-page.mjs -- the A/B page with the three sanity looks, built and used in headless Chrome from file:// (tests/browser-lib.mjs, whose
// guard kills the browser when the test ends).  Needs the frame sets solid, anchored and noise (node make-frames.mjs).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startBrowser } from '../../../../tests/browser-lib.mjs';
import { BUILD, loadWalk, readFrameSet, segments } from './lib.mjs';
import { buildPage, plan, frameUri } from './ab-page.mjs';

const walk = loadWalk(), names = ['solid', 'anchored', 'noise'];
const sets = names.map((n) => readFrameSet(join(BUILD, 'frames', `${n}.frames.json`), walk));
const SEED = 20261127;
const page = buildPage({ seed: SEED, sets, walk }), file = join(BUILD, 'ab-check.html');
writeFileSync(file, page.html);

const b = await startBrowser({ outDir: join(BUILD, 'shots'), width: 1000, height: 1100 });
const url = pathToFileURL(file).href;
const load = async () => { await b.send('Page.navigate', { url }); await b.sleep(300); await b.waitFor(`document.getElementById('where')?.textContent?.startsWith('Trial')`); };
const click = (sel) => b.evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
const val = (expr) => b.evaluate(expr);
const canvases = () => val(`['cl','cr'].map((id) => document.getElementById(id).toDataURL())`);

await load();
await val(`localStorage.clear()`); await load();
const T = plan(SEED, 3);
b.check('same seed, same plan; another seed can differ', JSON.stringify(plan(SEED, 3)) === JSON.stringify(T) && [1, 2, 3, 4, 5].some((s) => JSON.stringify(plan(s, 3)) !== JSON.stringify(T)));
b.check('three looks make three trials covering the three pairs', T.length === 3 && new Set(T.map((t) => [t.left, t.right].sort().join())).size === 3);
const sides = new Set(Array.from({ length: 40 }, (_, s) => plan(s, 2)[0].left));
b.check('over seeds, either look can be on the left', sides.size === 2);
b.check('the page opens from file:// on trial 1 of 3', (await val(`document.getElementById('where').textContent`)) === 'Trial 1 of 3');
const visible = await val(`document.body.innerText + [...document.querySelectorAll('[alt],[title]')].map((e) => e.alt + e.title).join(' ')`);
const dataText = page.html.slice(page.html.indexOf('const DATA = '), page.html.indexOf('const SECRET'));
const jsonNoPictures = dataText.replace(/data:image\/png;base64,[A-Za-z0-9+/=]+/g, '');
b.check('no look name is on the page or in its plain data before the reveal', !names.some((n) => visible.includes(n) || jsonNoPictures.includes(n)));
b.check('Reveal is disabled and the result hidden before any pick', await val(`document.getElementById('reveal').disabled && document.getElementById('result').hidden`));
await b.sleep(300);
const c0 = await canvases();
b.check('the two walk canvases are drawn and differ', c0[0] !== c0[1] && c0[0].length > 500 && c0[1].length > 500);
await b.shot('ab-trial1');
await click('#play'); await b.sleep(700);
const during = await val(`document.getElementById('frame').textContent`);
await click('#play'); await b.sleep(150);
const stopped = await val(`document.getElementById('frame').textContent`); await b.sleep(300);
b.check('Play animates the walk and Pause stops it', during !== 'frame 1 of 90' && stopped === await val(`document.getElementById('frame').textContent`), `${during}, ${stopped}`);
const c1 = await canvases();
b.check('the pictures changed with the walk', c1[0] !== c0[0] || c1[1] !== c0[1]);

// pick left, right, none; Reveal opens only after the third
const picks = ['left', 'right', 'none'];
let early = false;
for (let i = 0; i < 3; i++) {
  await click(`[data-pick="${picks[i]}"]`);
  if (i < 2) { early ||= !(await val(`document.getElementById('reveal').disabled`)); await click('#next'); }
}
b.check('Reveal stays disabled until the last pick, then opens', !early && !(await val(`document.getElementById('reveal').disabled`)));
// what is on screen now, by trial, to hold against the revealed mapping
const shown = [];
for (let i = 2; i >= 0; i--) {
  shown[i] = await val(`[...document.querySelectorAll('#stills .pair:first-child img')].map((e) => e.src)`);
  if (i) await click('#prev');
}
await click('#reveal');
const text = await val(`document.getElementById('text').value`);
const bySrc = new Map(sets.map((s) => [frameUri(s.stills[0].frame), s.name]));
const mapped = shown.every((pair, i) => text.includes(`trial ${i + 1}: left = ${bySrc.get(pair[0])}, right = ${bySrc.get(pair[1])}, pick = `));
b.check('the revealed mapping is the pictures that were shown, left and right, in every trial', mapped);
b.check('the revealed mapping is the seeded plan', T.every((t, i) => text.includes(`trial ${i + 1}: left = ${names[t.left]}, right = ${names[t.right]},`)));
b.check('the picks are in the result with the right names', text.includes(`pick = left (${names[T[0].left]})`) && text.includes(`pick = right (${names[T[1].right]})`) && text.includes('pick = no preference'));
b.check('the result gives the seed and each swim figure', text.includes(`seed ${SEED}`) && names.every((n) => new RegExp(`^${n}: preferred in \\d of 2 trials; swim \\d+\\.\\d\\d %`, 'm').test(text)));
const segOk = await val(`(() => { const s = document.getElementById('seg'); return s.options.length; })()`);
b.check('there are three walk segments', segOk === segments(walk).length);
await click('[data-pick="right"]');
b.check('picks are locked after the reveal', (await val(`document.getElementById('text').value`)) === text && await val(`[...document.querySelectorAll('[data-pick]')].every((e) => e.disabled)`));
await val(`document.getElementById('result').scrollIntoView()`); await b.shot('ab-revealed');
await load();
b.check('a reload keeps the revealed, locked result', (await val(`document.getElementById('text').value`)) === text);
await val(`localStorage.clear()`);
b.check('no page errors', b.pageErrors.length === 0, b.pageErrors.join(' | '));
await b.finish();
