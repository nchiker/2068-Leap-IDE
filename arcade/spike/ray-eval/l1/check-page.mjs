#!/usr/bin/env node
"use strict";
// check-page.mjs -- loads a blind page of pictures-lib.mjs in headless Chrome from file://: the trial count, no look name visible before the
// reveal, every trial pickable, the reveal's text with v4 on exactly one side of every trial.  tests/browser-lib.mjs's guard kills the browser.
//   node check-page.mjs page.html trials
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startBrowser } from '../../../../tests/browser-lib.mjs';

const file = resolve(process.argv[2]), N = Number(process.argv[3]);
const b = await startBrowser({ outDir: join(dirname(file), 'shots'), width: 1000, height: 1100 });
const val = (e) => b.evaluate(e);
const load = async () => { await b.send('Page.navigate', { url: pathToFileURL(file).href }); await b.sleep(300); await b.waitFor(`document.getElementById('where')?.textContent?.startsWith('Trial')`); };
await load(); await val(`localStorage.clear()`); await load();
b.check(`${N} trials`, await val(`document.getElementById('where').textContent`) === `Trial 1 of ${N}`);
b.check('no look name in the page text before the reveal', await val(`!/v4|seam-|fog|ceil|near|\\bhz\\b/.test(document.body.innerText)`));
for (let i = 0; i < N; i++) {
  await val(`document.querySelector('[data-pick="left"]').click()`);
  if (i < N - 1) await val(`document.getElementById('next').click()`);
}
await b.sleep(300);
b.check('both canvases are painted', await val(`['cl','cr'].every((id) => document.getElementById(id).getContext('2d').getImageData(0,0,128,96).data.some((v, i) => i % 4 !== 3 && v > 0))`));
await val(`document.getElementById('reveal').click()`);
const text = await val(`document.getElementById('text').value`);
const trials = text.split('\n').filter((l) => /^trial \d+:/.test(l));
b.check(`the reveal lists ${N} trials, each with v4 on exactly one side`, trials.length === N && trials.every((l) => /left = v4,/.test(l) !== /right = v4,/.test(l)), text);
await val(`localStorage.clear()`);
b.check('no page errors', b.pageErrors.length === 0, b.pageErrors.join(' | '));
await b.finish();
