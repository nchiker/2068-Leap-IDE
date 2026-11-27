# E0 look tools: contract (written and committed before any swim figure was computed)

Plan: `docs/ARCADE_RAY_EVALUATION_PLAN.md` sections 1 to 4 (Look). Source of the metric: Doom `spike-h/v7/walk-k.mjs` and
`docs/SPIKE_K_RESULTS.md` ("anchored error"). If anything below turns out wrong, the change and its reason go to `RESULTS.md`; the sanity order
and the metric are not altered to make the sanity check agree.

## 1. Inputs
- **Walk.** The poses the real v4 runtime renders while the compiled Vaults plays the recorded runs of `tests/arcade-m8-vaults-script.mjs`
  (real frame interrupt, TSRun). At every entry of `ray_render`: the tick number, `RV_X`, `RV_Y`, `RV_A` and the 32 x 32 map array (the door
  opens during the run). Stored once in `walk.json` and used from there. **WIN walk = primary**; LOSE walk = secondary.
- **Picture.** The 128 x 96 3D window as one colour per pixel (0..15): bitmap bit set = the ink of the pixel's attribute cell, else the paper;
  BRIGHT adds 8; bright black is counted as black (0); FLASH is not used. For v4 looks the attributes are the ones read from the running Vaults
  (top six cell rows and bottom six). A look may give other attributes (per cell), which then count.
- **Walls only.** No billboards.

## 2. Geometry of a frame (the same for every look with the same ray count)
Taken from the JS reference (`src/tools/raycast-ref.js`), never from the look under test. Per ray j of N = 128 / colw (Vaults: colw 4, N 32):
- drawn half height `hd` = the reference's `hh[j]` (clamped to 48);
- the DDA is repeated with the reference's own `frameSetup` / `axisRef` to get the hit cell and side; it must give the reference's `hh` and `pi`
  for every ray of every frame, else the tool stops;
- **face** = (axis, grid line, other cell coordinate, sign of the ray's component on that axis);
- **u** in [0, 1] = the exact float position of the ray's intersection with that face, along the face, increasing with the world coordinate
  (clamped to [0, 1]); the ray is the reference's integer ray vector `(rdx, rdy)`;
- **ht** = true half height = 48 / d, where d = t * 4096 is the exact perpendicular distance in cells (t from the same intersection). This is v4's
  own scale: `HGT[i] = floor(1536 / i)` with i = 32 d. Not clamped.

## 3. The two figures, per pair of consecutive frames i, i+1
A **wall pixel** of frame i is (ray j, sub-column s < colw, window row r) with `d < hd[j]`, where d = 47 - r above the horizon, r - 48 below.
- **flicker**: the share of wall pixels whose colour at the same screen position is different in frame i+1.
- **anchored error (the swim figure)**: each wall pixel is followed to the same world point in frame i+1:
  1. candidate = the ray k of frame i+1 on the same face with the smallest |u(k) - u(j)|;
  2. accepted only if k has a neighbour ray (k - 1 or k + 1) on the same face and |u(k) - u(j)| <= 0.5 * the largest |u| step to those neighbours
     (+ 1e-9);
  3. v = (d + 0.5) / ht(j); d1 = round(v * ht(k) - 0.5); the pixel is dropped if d1 < 0, d1 >= hd(k) or d1 >= 48;
  4. the target is ray k, the same sub-column s, row 47 - d1 (above) or 48 + d1 (below): it stays on its side of the horizon;
  5. counted as **compared**; counted as **bad** when the two colours differ.
  Anchored error = sum(bad) / sum(compared), pooled over all pairs of a set (not a mean of per-pair ratios).
- **coverage** = sum(compared) / sum(wall pixels). It depends only on geometry, so it must be identical for all looks with the same ray count.

Differences from Doom's metric, all forced by Leap: colours come from a mono bitmap plus attributes (so a change of paper under a clear bit counts
when attributes differ by row); `ht` uses the float distance (Doom used its 1/32-cell integer distance); the ray count follows `colw`.

## 4. Which pairs
- Only frames of consecutive game ticks are paired.
- **Primary: moving pairs** = pairs in which the pose or the map differs. Identical frames cannot swim and would only dilute the figure.
- Reported beside it: all pairs; turn-only pairs (angle differs, position and map equal); walk-only pairs (position differs, angle and map equal).

## 5. Sanity check: looks and expected order, fixed now
All three use the Vaults window attributes and the reference's wall silhouette.
- **S1 solid**: every wall pixel is ink.
- **S2 anchored**: a checker fixed to the wall: with v = (d + 0.5) / ht, signed negative above the horizon, a pixel is ink when
  `floor(2 u) + floor(2 (v + 1))` is odd (half a cell wide, a quarter of the full wall height tall). u is the ray's (section 2), v the pixel row's.
- **S3 noise**: a pixel is ink by a random bit that belongs to the screen position (x, r): 128 x 96 bits from mulberry32, seed 0x5EED, the same in
  every frame, half of them set on average.

**Expected, on the primary figure of the WIN walk: swim(S1) < swim(S2) < swim(S3), strictly.** If the order is different, that is the result:
the metric is reported as failing, nothing is tuned, and looks are judged by the owner alone (plan section 3).

Known weakness, stated in advance: S1 must score exactly 0 by construction (a followed pixel stays wall, on the same side of the horizon, and all
of those have one colour). So S1 < S2 tests little; the real test is S2 < S3. S3 also differs from S2 in spatial frequency, not only in anchoring.
So one **diagnostic without a pass criterion** is reported as well:
- **D1 screen checker**: a checker of S2's kind but fixed to the screen: ink when `floor(x / 16) + floor(r / 12)` is odd.
Its figure says how much a coarse screen-fixed pattern is punished compared with an anchored one; no order is predicted for it.

## 6. Baseline
`v4`: the reference's `drawWalls` with the default patterns `PAT` (Vaults uses them). It counts only if the JS window equals the window the real v4
`ray_render` draws, bit for bit (1,536 bitmap bytes), for walk frames: the compiled Vaults booted, `ray_render` called per pose with the walk's
map (the stage 0 method, `renderAt` of `arcade/tests/m8-common.mjs`), the window filled with random bytes before each call, billboards hidden; the
window attributes must equal the ones used for the figures. The check runs on every frame of both walks if the time allows (it is the sample the plan
asks for, taken whole).

## 7. Stills and walk segments for the blind A/B (fixed now)
- Stills: the stage 0 wall poses `start` (640, 7296, 34), `corridor` (2944, 7040, 0), `corner` (2944, 7040, 32) with the walk's first map, and the
  WIN walk frames at 25 %, 50 % and 75 % of its length.
- Animation: three segments of 90 WIN walk frames (6 s at 15 frames/s) starting at 10 %, 45 % and 80 % of its length.
