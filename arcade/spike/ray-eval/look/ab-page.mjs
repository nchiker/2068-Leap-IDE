#!/usr/bin/env node
"use strict";
// ab-page.mjs -- a blind A/B page from two or more frame sets: one static HTML file that works from file://.
//   node ab-page.mjs --seed N [--repeats R] [--out FILE] a.frames.json b.frames.json [c.frames.json ...]
// Every unordered pair of looks is a trial (R times with --repeats); the order of the trials and which look is on the left come from the seed.
// A trial shows the stills side by side and the WIN walk segments of CONTRACT section 7 animated in step.  The viewer picks Left, Right or No
// preference in every trial; only then can the mapping be revealed, which locks the picks and gives a result text to copy.  The reveal also shows
// each look's swim figure (primary), so that the figures cannot sway a pick.
// The blinding is for an honest viewer: names and figures are stored scrambled, not encrypted.  Do not show the viewer this command line, the
// stills sheet (it is labelled) or the seed before the reveal.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BUILD, W, H, loadWalk, readFrameSet, segments, walkGeometry, swim, png, sha, mulberry32 } from './lib.mjs';

/** The trials of n looks: [{ left, right }] (indices), pair order and sides from the seed. */
export function plan(seed, n, repeats = 1) {
  const r = mulberry32(seed), trials = [];
  for (let k = 0; k < repeats; k++) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) trials.push(r() < 0.5 ? { left: i, right: j } : { left: j, right: i });
  for (let i = trials.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [trials[i], trials[j]] = [trials[j], trials[i]]; }
  return trials;
}
export const frameUri = (f) => 'data:image/png;base64,' + png(f, W, H).toString('base64');
const KEY = 'ray-eval-look';
const scramble = (obj) => Buffer.from(Buffer.from(JSON.stringify(obj)).map((b, i) => b ^ KEY.charCodeAt(i % KEY.length))).toString('base64');

export function buildPage({ seed, repeats = 1, sets, walk }) {
  if (sets.length < 2) throw new Error('two or more frame sets are needed');
  if (new Set(sets.map((s) => s.name)).size !== sets.length) throw new Error('two frame sets have the same name');
  const segs = segments(walk);
  const trials = plan(seed, sets.length, repeats);
  // the pictures are stored under slot numbers in an order that comes from the seed, not from the command line
  const r = mulberry32(seed ^ 0x9E3779B9), order = sets.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const slotOf = []; order.forEach((setIndex, slot) => { slotOf[setIndex] = slot; });
  const pictures = order.map((i) => ({ stills: sets[i].stills.map((s) => frameUri(s.frame)), segs: segs.map((g) => sets[i].walks.win.slice(g.start, g.start + g.length).map(frameUri)) }));
  const geos = new Map();
  const figures = order.map((i) => {
    const s = sets[i];
    if (!geos.has(s.colw)) geos.set(s.colw, walkGeometry(walk.walks.win, s.colw));
    return { name: s.name, swim: Number(swim(walk.walks.win, geos.get(s.colw), s.walks.win).moving.swim.toFixed(2)) };
  });
  const digest = sha(JSON.stringify([seed, repeats, pictures])).slice(0, 16);
  const data = { digest, stillNames: sets[0].stills.map((s) => s.name), segNames: segs.map((g) => `walk from ${g.name}`),
    trials: trials.map((t) => [slotOf[t.left], slotOf[t.right]]), pictures };
  const secret = scramble({ seed, repeats, walk: walk.sha.slice(0, 16), looks: figures });
  return { html: HTML.replace('__DATA__', () => JSON.stringify(data)).replace('__SECRET__', () => secret), digest, trials };
}

const HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Blind wall comparison</title>
<style>
  body { background: #222; color: #ddd; font: 15px/1.5 system-ui, sans-serif; margin: 0; padding: 16px; }
  h1 { font-size: 20px; } h2 { font-size: 17px; margin: 20px 0 8px; }
  .pair { display: flex; gap: 24px; flex-wrap: wrap; margin-bottom: 12px; }
  .pair figure { margin: 0; } .pair figcaption { margin-bottom: 4px; }
  img.px, canvas.px { width: 384px; max-width: 100%; aspect-ratio: 4 / 3; image-rendering: pixelated; background: #000; display: block; }
  button, select, input { font: inherit; padding: 4px 12px; background: #333; color: #eee; border: 1px solid #777; border-radius: 4px; }
  button:disabled { opacity: .45; } button[aria-pressed="true"] { background: #e0b040; color: #111; border-color: #e0b040; }
  .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin: 10px 0; }
  textarea { width: 100%; max-width: 800px; height: 16em; background: #111; color: #ddd; font: 13px/1.4 monospace; }
</style></head><body>
<h1>Blind wall comparison</h1>
<p>Each trial shows two versions of the same views and the same walk. Pick the one you prefer (or no preference). Names stay hidden until every trial has a pick.</p>
<div class="row"><button id="prev">Previous trial</button><strong id="where"></strong><button id="next">Next trial</button></div>
<h2>Walk (both sides in step)</h2>
<div class="row"><select id="seg"></select><button id="play">Play</button><button id="back">Step back</button><button id="fwd">Step forward</button>
  <label>Speed <select id="fps"><option value="15">15 frames/s (the game)</option><option value="7.5">7.5 frames/s</option><option value="3">3 frames/s</option></select></label><span id="frame"></span></div>
<div class="pair"><figure><figcaption>Left</figcaption><canvas class="px" id="cl" width="128" height="96"></canvas></figure>
  <figure><figcaption>Right</figcaption><canvas class="px" id="cr" width="128" height="96"></canvas></figure></div>
<div class="row" id="picks"><span>This trial:</span><button data-pick="left">Prefer left</button><button data-pick="right">Prefer right</button><button data-pick="none">No preference</button>
  <label>Note <input id="note" size="40" maxlength="200"></label></div>
<h2>Stills</h2>
<div id="stills"></div>
<div class="row"><button id="reveal" disabled>Reveal</button><span id="status"></span></div>
<div id="result" hidden><h2>Result</h2><textarea id="text" readonly></textarea><div class="row"><button id="copy">Copy result</button><span id="copied"></span></div></div>
<script>
"use strict";
const DATA = __DATA__;
const SECRET = "__SECRET__";
const $ = (id) => document.getElementById(id);
const store = 'ray-ab-' + DATA.digest, N = DATA.trials.length;
let state = { picks: Array(N).fill(null), notes: Array(N).fill(''), revealed: false };
try { const s = JSON.parse(localStorage.getItem(store)); if (s && s.picks.length === N) state = s; } catch (e) { /* no storage */ }
const save = () => { try { localStorage.setItem(store, JSON.stringify(state)); } catch (e) { /* no storage */ } };
const cache = new Map();
const image = (uri) => { let i = cache.get(uri); if (!i) { i = new Image(); i.src = uri; cache.set(uri, i); } return i; };
let trial = 0, seg = 0, k = 0, timer = null, info = null;
const seen = () => DATA.trials[trial].map((slot) => DATA.pictures[slot].segs[seg]);
function draw() {
  const frames = seen(), imgs = frames.map((f) => image(f[k]));
  const paint = () => [['cl', 0], ['cr', 1]].forEach(([id, n]) => $(id).getContext('2d').drawImage(imgs[n], 0, 0));
  Promise.all(imgs.map((i) => i.decode())).then(() => { if (imgs[0] === image(seen()[0][k]) && imgs[1] === image(seen()[1][k])) paint(); }).catch(() => {});
  $('frame').textContent = 'frame ' + (k + 1) + ' of ' + frames[0].length;
}
function stop() { clearInterval(timer); timer = null; $('play').textContent = 'Play'; }
function play() { stop(); $('play').textContent = 'Pause'; timer = setInterval(() => { k = (k + 1) % seen()[0].length; draw(); }, 1000 / Number($('fps').value)); }
function step(d) { stop(); const n = seen()[0].length; k = (k + d + n) % n; draw(); }
function show() {
  $('where').textContent = 'Trial ' + (trial + 1) + ' of ' + N;
  $('prev').disabled = trial === 0; $('next').disabled = trial === N - 1;
  const box = $('stills'); box.textContent = '';
  DATA.stillNames.forEach((name, i) => {
    const row = document.createElement('div'); row.className = 'pair';
    DATA.trials[trial].forEach((slot, side) => {
      const fig = document.createElement('figure'), cap = document.createElement('figcaption'), img = document.createElement('img');
      cap.textContent = (side ? 'Right' : 'Left') + ': ' + name; img.className = 'px'; img.alt = cap.textContent; img.src = DATA.pictures[slot].stills[i];
      fig.append(cap, img); row.append(fig);
    });
    box.append(row);
  });
  for (const b of document.querySelectorAll('[data-pick]')) { b.setAttribute('aria-pressed', String(state.picks[trial] === b.dataset.pick)); b.disabled = state.revealed; }
  $('note').value = state.notes[trial]; $('note').disabled = state.revealed;
  const left = state.picks.filter((p) => !p).length;
  $('reveal').disabled = left > 0 || state.revealed;
  $('status').textContent = state.revealed ? 'Revealed: the picks are locked.' : left ? left + ' of ' + N + ' trials still need a pick.' : 'Every trial has a pick.';
  draw();
}
function unscramble() {
  const raw = atob(SECRET), key = 'ray-eval-look';
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c, i) => c.charCodeAt(0) ^ key.charCodeAt(i % key.length))));
}
function result() {
  info = unscramble();
  const name = (slot) => info.looks[slot].name, wins = info.looks.map(() => 0), shown = info.looks.map(() => 0);
  const lines = ['Blind A/B result', 'page ' + DATA.digest + ', seed ' + info.seed + ', repeats ' + info.repeats + ', walk ' + info.walk, ''];
  DATA.trials.forEach(([l, r], i) => {
    const p = state.picks[i];
    shown[l]++; shown[r]++; if (p === 'left') wins[l]++; if (p === 'right') wins[r]++;
    lines.push('trial ' + (i + 1) + ': left = ' + name(l) + ', right = ' + name(r) + ', pick = ' + (p === 'none' ? 'no preference' : p + ' (' + name(p === 'left' ? l : r) + ')') + (state.notes[i] ? ', note: ' + state.notes[i] : ''));
  });
  lines.push('');
  info.looks.map((x, s) => ({ x, s })).sort((a, b) => wins[b.s] - wins[a.s] || (a.x.name < b.x.name ? -1 : 1))
    .forEach(({ x, s }) => lines.push(x.name + ': preferred in ' + wins[s] + ' of ' + shown[s] + ' trials; swim ' + x.swim.toFixed(2) + ' % (WIN walk, moving pairs)'));
  $('text').value = lines.join('\\n'); $('result').hidden = false;
}
DATA.segNames.forEach((n, i) => $('seg').append(new Option(n, i)));
$('seg').onchange = () => { seg = Number($('seg').value); k = 0; draw(); };
$('play').onclick = () => (timer ? stop() : play());
$('fps').onchange = () => { if (timer) play(); };
$('back').onclick = () => step(-1); $('fwd').onclick = () => step(1);
$('prev').onclick = () => { stop(); trial--; k = 0; show(); };
$('next').onclick = () => { stop(); trial++; k = 0; show(); };
for (const b of document.querySelectorAll('[data-pick]')) b.onclick = () => { if (state.revealed) return; state.picks[trial] = b.dataset.pick; save(); show(); };
$('note').oninput = () => { state.notes[trial] = $('note').value; save(); };
$('reveal').onclick = () => { if (state.picks.some((p) => !p)) return; state.revealed = true; save(); result(); show(); };
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('text').value); $('copied').textContent = 'Copied.'; }
  catch (e) { $('text').select(); $('copied').textContent = 'The browser did not allow it: the text is selected, press Ctrl+C.'; }
};
if (state.revealed) result();
show();
</script></body></html>
`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const opt = (name, dflt) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
  const seedText = opt('--seed', null), seed = Number(seedText), repeats = Number(opt('--repeats', 1)), out = resolve(opt('--out', join(BUILD, 'ab.html')));
  if (seedText === null || !Number.isInteger(seed) || !Number.isInteger(repeats) || repeats < 1 || args.length < 2) {
    console.error('usage: node ab-page.mjs --seed N [--repeats R] [--out FILE] a.frames.json b.frames.json [...]'); process.exit(2);
  }
  const walk = loadWalk();
  const page = buildPage({ seed, repeats, walk, sets: args.map((f) => readFrameSet(resolve(f), walk)) });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, page.html);
  console.log(`${out}: ${page.trials.length} trial(s), ${(page.html.length / 1048576).toFixed(1)} MB, page ${page.digest}`);
}
