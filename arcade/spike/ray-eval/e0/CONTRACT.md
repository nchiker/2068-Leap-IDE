# E0: worst-pose set for the v4 raycaster (contract)

Written before any search run. Plan: `docs/ARCADE_RAY_EVALUATION_PLAN.md` sections 1 to 3; runbook stage 1 item 1. The limits below are
not changed after the first measurement (the owner may replace them). Throwaway spike: no production file and no existing test changes.
All numbers are TSRun T-states, interrupts off, no contention, no real hardware.

## 1. What is measured
- `ray_render` on the real runtime v4 (`arcade/build/v4`), walls only (no billboard instances), called as `callRoutine` does.
- **Cold frame.** T depends on the previous frame: `gen_mul` keeps a multiply routine whose (m, kind) it already holds, and `dda_patch` runs
  only when the quadrant changes (`R_QUAD`). Every figure of the pose set is taken with the six multiply buffers' kind bytes and `R_QUAD`
  set to $FF (the state after boot), so T is a function of (map, colw, pose) only and no cache hit lowers it.
- A JavaScript cost model may rank candidates. No model figure is ever reported as a result; every reported T is an exact TSRun T.

## 2. Maps and pose domain
- Three lists: `m16` = `spikeMap(16)`, `m32` = `spikeMap(32)`, `vaults` = the `vl_maze` map of `vaults.assets.json` as loaded (door
  closed, 32 x 32). Each list is measured at colw 4 and colw 2.
- A legal pose: integer x, y in 8.8 inside an empty cell of the map, any 1/256 fraction (0 included), angle 0..255. This is what the
  runtime accepts. It is wider than what a game reaches (Vaults keeps the player off the walls); that is not filtered.

## 3. The search
Deterministic: every random choice comes from a seeded generator (`rng(seed)` of `m3-scenes.mjs` or a local one) with fixed seeds; ties are
broken by pose order. Per (map, colw), for the metrics total, cast and draw:
1. Model pass: every empty cell x a grid of fractions in each axis x all 256 angles. The model is fitted (least squares on frame features) to
   a seeded random sample of exact measurements; its error on a second, independent sample is reported.
2. Exact measurement of the model's best candidates, of the hand-picked poses, of the 16 `spikePoses` and of a seeded random sample.
3. Hill climbing on exact T from several different starts (different cell or angle): position steps, diagonal steps and angle steps of
   several sizes; then line searches (all 256 x fractions, all 256 y fractions, all 256 angles, all empty cells with the rest fixed) until
   nothing improves.

## 4. What the pose set must satisfy
1. `m16`, `m32` and `vaults`: 400 poses each, all unique and legal. Each is measured at colw 4 and colw 2.
2. Parts, each pose tagged: `spike16` (the 16 `spikePoses`; not for `vaults`), `hand` (edge cases: 1/256 from walls and in corners, zero
   fractions, axis-aligned and near-axis angles, angles whose ray fan has an exactly zero component at 32 or at 64 rays, long straight
   views), `worst` (distinct poses found by the search: the best ones of every metric at both colw), `random` (seeded, uniform over empty
   cells, fractions and angles; fills the list to 400, at least 200 of them).
3. For every metric and colw the best pose found by the search is in the list.
4. The fixture is reproduced byte for byte by running the generator again.
5. The list's worst total per (map, colw) is at least the cold worst of the 16 `spikePoses`.

## 5. Checks of the perf script (all must hold, else it exits non-zero)
1. Every pose: the machine's window bytes equal the JS reference (`castFrame` + `drawWalls`) after the window was filled with garbage;
   the ray arrays (half height, pattern index, distance) are equal; nothing outside the window and no attribute byte changed. Every
   mismatch is listed with map, colw and pose; none is dropped from the set or from the figures.
2. The split by program counter: setup (`ray_setup` and what it calls, `gen_muls` included), cast (`ray_cast` loop, `ray_one`,
   `dda_patch`, `axis`, the DDA loop, `HITX` / `HITY` / `hit_c`, the RAM multiply routines), wall draw (`rw_column`, the row chain, the two
   RST handlers), other (`ray_render` itself and `ray_bb`'s early return). A program counter outside these ranges is an error. The parts sum
   to the total of an independent `callRoutine` measurement, for every pose.
3. The DDA steps counted on the machine equal the reference's, for every pose.
4. The 16 `spikePoses`, run the way `m8-runtime-perf.mjs` runs them (one machine per map and colw, in order, caches kept, files
   alternating), are compared with the table of `ARCADE_RAY_BASELINE.md` section 1. Differences are reported, not adjusted away.

## 6. Time box
Half a session. If it runs out, the result is "not shown", with what was learned.

## 7. What this cannot show
The result is the worst pose **found**, not a proven maximum. Not covered: billboards, other maps, Vaults with the door open, interrupts,
contention.

## Amendment 1 (before any search run): the cold state of section 1
A trial of the measuring code (no search) showed that section 1's recipe is not pure. With only the kind bytes at $FF, a buffer whose old m
byte happens to equal the pose's m takes `gen_mul`'s longer miss path (11 T a routine, 44 T a frame: 153,625 then 153,669 T for one pose).
A running game cannot reach that state, because a buffer's kind never changes, so an equal m is always a hit. The cold state is therefore:
each of the four wall multiply buffers holds m = (the pose's m) XOR $FF and kind $FF; `R_QUAD` = $FF. This is what a previous frame with a
different fraction leaves. T is then a function of (map, colw, pose) only; check 5.2 (an independent second measurement) tests that.

## Amendment 2 (after the first search run, before the pose set was made): a second pass
Only 1 or 2 of the 40 climb starts reached the best total or cast value, so a second, independently seeded pass was added: `probe.mjs`, an
iterated local search (per metric 6 walkers x 25 random kicks, each followed by the same hill climb). "The search" of sections 3 and 4
includes it. It adds method and poses and changes no limit.
