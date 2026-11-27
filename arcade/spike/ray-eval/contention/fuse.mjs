"use strict";
// Run one timing cartridge in Fuse (headless, stock TS2068 ROMs).  Debugger breakpoints print spectrum:frames and ula:tstates at MSTART
// and MEND, HL and DE at MSUM, and exit Fuse at MDONE.
//   node fuse.mjs CART_DIR [out=fuse.json]
import { readFileSync, writeFileSync, openSync, closeSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT, MODEL, labelSamples } from './lib.mjs';

const dir = process.argv[2], outName = process.argv[3] || 'fuse.json';
const cart = JSON.parse(readFileSync(join(dir, 'cart.json'), 'utf8'));
const { MSTART, MEND, MSUM, MDONE } = cart.marks;
const bps = [[MSTART, ['print spectrum:frames', 'print ula:tstates']], [MEND, ['print spectrum:frames', 'print ula:tstates']],
  [MSUM, ['print z80:hl', 'print z80:de']], [MDONE, null]];
const cmds = [];
bps.forEach(([addr, list], i) => {
  cmds.push(`break 0x${addr.toString(16)}`);
  cmds.push(`commands ${i + 1}`, ...(list ? [...list, 'continue'] : ['exit 0']), 'end');
});
const log = join(dir, outName.replace(/json$/, 'log'));
const fd = openSync(log, 'w');
const env = { ...process.env, SDL_VIDEODRIVER: 'dummy', SDL_AUDIODRIVER: 'dummy' };
delete env.DISPLAY; delete env.WAYLAND_DISPLAY;
const t0 = Date.now();
const r = spawnSync('fuse', ['--machine', 'ts2068', '--rom-ts2068-0', join(ROOT, 'tsrun/roms/ts2068-0.rom'), '--rom-ts2068-1', join(ROOT, 'tsrun/roms/ts2068-1.rom'),
  '--no-sound', '--no-confirm-actions', '--no-autosave-settings', '--speed', '10000', '--debugger-command', cmds.join('\n'), cart.dck],
  { env, stdio: ['ignore', fd, fd], timeout: +(process.env.FUSE_TIMEOUT || 1800) * 1000, killSignal: 'SIGKILL' });
closeSync(fd);
const v = readFileSync(log, 'utf8').split('\n').filter((l) => /^0x[0-9a-f]+$/.test(l)).map((l) => parseInt(l, 16));
if (v.length !== cart.nsamples * 6) throw new Error(`${cart.spec.tag} fuse: ${v.length} values, expected ${cart.nsamples * 6} (exit ${r.status}, signal ${r.signal}; log ${log})`);
const F = MODEL.fuse.frame, samples = [];
for (let i = 0; i < v.length; i += 6) samples.push({ start: v[i + 1], t: (v[i + 2] * F + v[i + 3]) - (v[i] * F + v[i + 1]) - 21, s1: v[i + 4], s2: v[i + 5] });
writeFileSync(join(dir, outName), JSON.stringify({ samples: labelSamples(cart, samples), exit: r.status, seconds: (Date.now() - t0) / 1000 }));
console.log(`${cart.spec.tag} fuse: ${samples.length} samples, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
