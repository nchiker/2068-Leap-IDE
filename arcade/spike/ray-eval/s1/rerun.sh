#!/bin/sh
# rerun.sh -- S1: every check and measurement on the final build, in two chains (about an hour on a shared 8-core machine).
#   sh rerun.sh A     perf of the variants, the Z80 sweep, the interrupt test (+ its self-tests), the mutants, the bytes
#   sh rerun.sh B     Fuse (stock and code-moved), the worst-pose search
#   (the JS model sweep: node sweep-model.mjs 1000000 > sweep-model-output.txt)
cd "$(dirname "$0")" || exit 1
if [ "$1" = A ]; then
  node perf.mjs > perf-output.txt 2>&1
  for v in no-fast loop-only mul8; do node perf.mjs --variant $v > perf-$v.txt 2>&1; done
  node perf.mjs --variant v4tree > perf-v4tree-control.txt 2>&1
  node sweep-z80.mjs 1000 > sweep-z80-output.txt 2>&1; echo "exit $?" >> sweep-z80-output.txt
  node irq.mjs 360 > irq-output.txt 2>&1; echo "exit $?" >> irq-output.txt
  for f in ix iy a flags; do echo "--- self-test --fault $f (must FAIL):" >> irq-output.txt; node irq.mjs 60 --fault $f 2>&1 | tail -2 >> irq-output.txt; done
  node mutate.mjs > mutants-output.txt 2>&1; echo "exit $?" >> mutants-output.txt
  node bytes.mjs > bytes-output.txt 2>&1
  echo chain A done
elif [ "$1" = B ]; then
  node fuse.mjs stock code-moved > fuse-output.txt 2>&1; echo "exit $?" >> fuse-output.txt
  rm -f build/search-s1.json
  node search.mjs > search-output.txt 2>&1; echo "exit $?" >> search-output.txt
  echo chain B done
fi
