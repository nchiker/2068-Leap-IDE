#!/usr/bin/env node
"use strict";
// run-checks.mjs -- the production ray-mode runtime tests, unchanged, on a tree of make-tree.mjs.  Logs go to <tree>/check-logs/; prints one line per
// suite and every failing check.   node arcade/spike/ray-eval/mem/m1/run-checks.mjs <stage 0..3> [suite ...]
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTree } from './make-tree.mjs';

const SUITES = ['m8-runtime', 'm8-runtime-api', 'm8-runtime-mem', 'm8-runtime-perf', 'm8-runtime-regs', 'm11-runtime-bank'];
const stage = Number(process.argv[2]);
const suites = process.argv.length > 3 ? process.argv.slice(3) : SUITES;
const tree = makeTree(stage);
const logs = join(tree, 'check-logs');
mkdirSync(logs, { recursive: true });
for (const s of suites) {
  const t0 = Date.now();
  const r = spawnSync('node', [join(tree, 'arcade/tests', s + '.mjs')], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  writeFileSync(join(logs, s + '.log'), out);
  const lines = out.trimEnd().split('\n');
  console.log(`stage ${stage} ${s}: exit ${r.status}, ${Math.round((Date.now() - t0) / 1000)} s: ${lines[lines.length - 1]}`);
  for (const l of lines) if (/^\s*(FAIL|not ok|✗)|\bFAIL\b/.test(l)) console.log('    ' + l.trim().slice(0, 300));
  if (r.status !== 0 && !lines.some((l) => /FAIL/.test(l))) console.log(lines.slice(-15).join('\n'));
}
