# E0 results: v4 `ray_render` on a searched pose set

Contract: `CONTRACT.md` (committed before any search; amendment 1 before it, amendment 2 after the first search). TSRun T-states, walls only,
interrupts off, no contention, no real hardware. Full output of the perf script: `perf-output.txt`.

**These are the worst poses found, not a proven worst case.**

## Rerun
```
git submodule update --init tsrun
cd arcade/spike/ray-eval/e0
node perf.mjs                 # re-measures poses.json with every check (about a minute); exit 1 on a failed check
node perf.mjs --self-test     # the picture check fails on two seeded faults
# regenerating the fixture (about 40 minutes on 8 cores; overwrites poses.json and search-report.json):
node search-all.mjs && node search-all.mjs probe && node make-poses.mjs
```
`perf.mjs` builds runtime v4 itself (sjasmplus). `build/` here is ignored by git.

Files: `poses.json` (the fixture: `m16`, `m32`, `vaults`, 400 poses each, every list run at colw 4 and 2), `search-report.json` (per
search: model error, every climb's end value, probe results), `lib.mjs` (measurement, split, checks), `model.mjs`, `climb.mjs`,
`search.mjs`, `probe.mjs`, `search-all.mjs`, `make-poses.mjs`, `hand.mjs`, `perf.mjs`.

## Checks
- All 2,400 renders (3 lists x 2 colw x 400) equal the JS reference bit for bit: window bytes (pre-filled with garbage) and the three ray
  arrays; no attribute or out-of-window byte changed. **No mismatch.** The check covers the poses in the set only: the other poses the
  search measured (millions of model evaluations, hundreds of thousands of exact renders per search) were timed, not compared.
- DDA steps counted on the machine equal the reference's on every pose.
- The split's parts sum to a second, independent `callRoutine` measurement (fresh machine, other display file, reverse order) on every
  pose; no program counter fell outside the ranges. `other` is a constant 263 T, as in the baseline.
- The whole generator (all searches, all probes, `make-poses.mjs`) was run a second time: `poses.json`, `search-report.json` and the 12
  per-search outputs are byte for byte the same.
- **The 16 spikePoses reproduce `ARCADE_RAY_BASELINE.md` section 1 with no difference in any figure** (run warm, as `m8-runtime-perf.mjs`
  does).

## Cold and warm figures
`ray_render` depends on the previous frame (kept multiply routines, patched quadrant). All pose-set figures are **cold** (no cache can hit;
amendment 1), as after a frame with other position fractions. The baseline's 16-pose figures are warm. Mean setup is about 6,000 T cold
against 3,300 to 4,000 warm. Compare cold with cold: the cold 16-pose worsts are 129,479 / 221,566 / 153,625 / 266,248 T
(4/16, 2/16, 4/32, 2/32), against 128,505 / 219,850 / 153,625 / 266,248 warm.

## v4 baseline on the new set (400 poses a list)
Worst / mean. Each column is its own worst, so the parts of a row do not add up to its worst total.

| map | colw | total | setup | cast | wall draw | cast per ray, mean | DDA steps per ray: mean / worst frame / longest ray |
|---|---|---|---|---|---|---|---|
| 16x16 | 4 | **150,510** / 122,975 | 6,707 / 6,032 | 103,420 / 77,890 | 41,721 / 38,789 | 2,434 | 4.9 / 12.7 / 21 |
| 16x16 | 2 | **259,990** / 208,516 | 6,729 / 6,054 | 206,252 / 155,555 | 53,601 / 46,644 | 2,431 | 4.9 / 12.5 / 21 |
| 32x32 | 4 | **179,247** / 135,195 | 6,707 / 6,007 | 132,776 / 89,846 | 41,726 / 39,079 | 2,808 | 9.0 / 23.1 / 46 |
| 32x32 | 2 | **316,338** / 232,484 | 6,729 / 6,029 | 262,491 / 179,373 | 53,960 / 46,819 | 2,803 | 8.9 / 22.9 / 45 |
| Vaults | 4 | **150,323** / 124,580 | 6,707 / 6,062 | 103,995 / 79,274 | 41,716 / 38,981 | 2,477 | 5.4 / 13.0 / 35 |
| Vaults | 2 | **260,296** / 211,252 | 6,729 / 6,084 | 206,527 / 158,314 | 53,764 / 46,590 | 2,474 | 5.4 / 12.9 / 35 |

The means are means of this set, which holds edge cases and searched worst poses (about 40 % of it). They are not typical-play figures and
are **not comparable with the 16-pose means**. For before / after work, compare the same set, pose by pose.

## Above the 16-pose worst (cold to cold)
| map, colw | 16-pose worst | worst found | above | above the baseline's warm figure |
|---|---|---|---|---|
| 16x16, 4 | 129,479 | 150,510 | +21,031 (+16.2 %) | +22,005 (+17.1 %) |
| 16x16, 2 | 221,566 | 259,990 | +38,424 (+17.3 %) | +40,140 (+18.3 %) |
| 32x32, 4 | 153,625 | 179,247 | +25,622 (+16.7 %) | +25,622 (+16.7 %) |
| 32x32, 2 | 266,248 | 316,338 | +50,090 (+18.8 %) | +50,090 (+18.8 %) |

- Cast alone, against the baseline's warm 16-pose cast worst: 85,467 -> 103,420 (+21 %), 169,292 -> 206,252 (+22 %), 109,136 -> 132,776
  (+22 %), 214,868 -> 262,491 (+22 %). Wall draw: only +4 % at 4 px (40,244 -> 41,721; 40,088 -> 41,726), +6 % and +13 % at 2 px.
- **`m8-runtime-perf.mjs` budgets:** the searched 32x32 worsts are over them (179,247 against 174,350 at 4 px; 316,338 against 299,200
  at 2 px). The 16x16 ones are inside (150,510 / 158,500; 259,990 / 272,000). That test still passes: it measures only the 16 poses. It
  was not changed.
- At 2 px on the 32x32 spike map the walls alone (316,338) exceed the 234,752 T of a 15 frames/s tick; at 2 px on 16x16 and Vaults the
  worst walls (about 260,000) do too.
- Vaults has no 16-pose figure. The 128,963 / 154,061 T the runbook quotes beside Vaults are the spike maps' figures.
- Random poses alone reach less: the set's random part tops out at 145,289 / 251,006 / 167,527 / 297,449 / 142,732 / 247,398 T (in the row
  order of the v4 table above), 3.5 to 6.5 % under the worst found.

## The worst poses (8.8 integers; angle 0..255)
| map | colw | by | x, y, angle | cells | total | cast | draw |
|---|---|---|---|---|---|---|---|
| 16x16 | 4 | total and cast | 3087, 3351, 168 | 12.06, 13.09 | 150,510 | 103,420 | 40,199 |
| 16x16 | 4 | draw | 256, 3558, 24 | 1.00, 13.90 | 116,138 | 69,437 | 41,721 |
| 16x16 | 2 | total | 3075, 3391, 172 | 12.01, 13.25 | 259,990 | 205,968 | 47,109 |
| 16x16 | 2 | cast | 3075, 3359, 170 | 12.01, 13.12 | 259,874 | 206,252 | 46,709 |
| 16x16 | 2 | draw | 2718, 3551, 158 | 10.62, 13.87 | 203,935 | 143,582 | 53,601 |
| 32x32 | 4 | total | 6847, 449, 84 | 26.75, 1.75 | 179,247 | 132,621 | 39,656 |
| 32x32 | 4 | cast | 6847, 457, 84 | 26.75, 1.79 | 179,206 | 132,776 | 39,460 |
| 32x32 | 4 | draw | 1505, 2790, 24 | 5.88, 10.90 | 126,299 | 77,843 | 41,726 |
| 32x32 | 2 | total | 6877, 385, 85 | 26.86, 1.50 | 316,338 | 262,235 | 47,111 |
| 32x32 | 2 | cast | 6923, 257, 87 | 27.04, 1.00 | 315,979 | 262,491 | 46,496 |
| 32x32 | 2 | draw | 4944, 4661, 38 | 19.31, 18.21 | 199,319 | 139,090 | 53,960 |
| Vaults | 4 | total | 7487, 7743, 155 | 29.25, 30.25 | 150,323 | 103,836 | 39,596 |
| Vaults | 4 | cast | 7725, 7743, 147 | 30.18, 30.25 | 150,004 | 103,995 | 39,118 |
| Vaults | 4 | draw | 2285, 5176, 217 | 8.93, 20.22 | 123,922 | 75,877 | 41,716 |
| Vaults | 2 | total | 7767, 7871, 148 | 30.34, 30.75 | 260,296 | 205,896 | 47,487 |
| Vaults | 2 | cast | 7709, 7775, 148 | 30.11, 30.37 | 259,359 | 206,527 | 45,919 |
| Vaults | 2 | draw | 309, 3760, 230 | 1.21, 14.69 | 197,582 | 137,628 | 53,764 |

- The 32x32 cast worst is the long view down the east corridor, as in Doom: its (27.004, 1.004) angle 86 and this set's (27.04, 1.00)
  angle 87 at 2 px are almost the same pose.
- In the worst 32x32 totals the DDA loop is the largest part: 66,433 of 179,247 T at 4 px and 130,006 of 316,338 at 2 px (about 20 steps a
  ray). `rayOne`, `axis` and `hit`, which are per ray and barely depend on the pose, add about 46,500 T at 4 px and 93,000 at 2 px
  (section 3 of `perf-output.txt`).
- The Vaults best poses are 54 to 200 /256 of a cell from the nearest wall, so the game's 40/256 wall clearance does not rule them out.
  Whether a player can walk to each of them was not checked.

## How the search went
Per (map, colw): a model pass over 1.5 to 7.6 million poses, then 247,000 to 389,000 exact renders in `search.mjs` and 238,000 to 377,000
in `probe.mjs` (the two counts can overlap).

- **Model** (ranking only): on 1,500 poses it was not fitted to, mean absolute error 5 to 9 T on total and cast; exact minus model lay in
  -377 .. +86 T. Draw error 0 (at most 1 T).
- Random sampling plus the grid model pass ended 0.8 to 2.2 % under the values reached after refining the fractions on the model (m16
  colw 4 total: 148,262 -> 150,510). The refinement did most of the work: in 7 of the 12 total and cast searches its best pose was still the
  best after all 40 climbs. In the other 5, climbing or the 2-D sweep added 49 to 492 T.
- **The surface is rugged.** Of 40 climb starts, only 1 or 2 ended at the best total or cast, and where the refinement had already found
  it, that includes the start that began on it. So the other climbs did not find their way there. (Draw: 3 to 23 starts reached the best.)
- The 2-D sweep of all 65,536 fraction pairs improved two results, by at most 147 T on total (m32 colw 2) and 156 T on cast (Vaults
  colw 4).
- **The probe** (independent seed) beat the search in 2 of 18 metrics, both on m32 colw 4: total +99 T (179,148 -> 179,247), cast +244 T
  (132,532 -> 132,776). In the other 16 it ended at the same value. Several of its 6 walkers reached that value in most metrics, but one
  walker starts on the search's best, so this is weaker evidence than it looks.

## What the search might still miss
- **It is not exhaustive.** A 32x32 map has about 14 thousand million poses (825 cells x 65,536 fraction pairs x 256 angles); far under 0.01 %
  were rendered. The model pass looked at 36 fraction pairs per (cell, angle) and refined only the best 3,000 pairs per metric, one
  fraction axis at a time. A (cell, angle) that is poor on the grid and very good at some other fraction pair can be missed.
- The probe's find shows that the first search did leave something. Misses of the same order (a few hundred T, about 0.2 %) are plausible.
  That is a judgement, not a bound; nothing here bounds the true worst from above.
- The probe only walks from the search's best poses (with kicks of a few cells and angle steps at most), so a far-away region that both
  missed would stay missed. The model pass and the all-cells line search reduce that risk but do not remove it.
- The model's error was measured on random poses. Near the extremes it is an extrapolation.
- **The worst is a property of the map.** These are three maps. A 32x32 map with long open views (the longest ray here is 46 steps) can be
  worse; no bound over all legal maps was measured. Vaults was searched with the **door closed**; with it open, rays run further into the
  vault, and that was not measured.
- Not included: billboards, the frame interrupt and sound, contention, real hardware.
- A pose's worst total is not the worst game tick: logic, HUD and billboards peak at other poses.

## Deviations
- The fixture is in this folder, not `arcade/tests/fixtures/` as runbook stage 1 item 1 says (the E0 brief and plan rule 1 keep spikes here).
- Amendment 1 (cold-cache state) and amendment 2 (the probe), both in `CONTRACT.md`. No limit changed.
- Of runbook stage 1, only item 1 was done. No production file and no existing test changed; `verify --all` was not run.
- The runbook's review point for item 1 (a higher model reviews whether the search reaches the worst case) is still open.
