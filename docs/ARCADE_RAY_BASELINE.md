# Ray engine baseline (stage 0 of `ARCADE_RAY_RUNBOOK.md`)

2026-11-27, branch `ray-stage0`, no code changed. Runtime `arcade/build/v4`. TSRun T-states (a refresh is 58,688 T), no contention, no real hardware.
Do not re-measure these in later stages; compare against them.

## 1. Render, the spike's 16 poses, no billboards
From `arcade/tests/m8-runtime-perf.mjs` (14 checks pass). The setup / cast / draw split is from a one-off script that single-stepped `ray_render` and
sorted T by program counter (not kept in the repo; stage 1 should add the split to the perf harness). "Cast" includes `axis`, the DDA, `hit_c` and the
multiply routines; "draw" is `rw_column` and the row chain. 263 T of call overhead is in neither.

| colw, map | total worst / mean | setup mean | cast worst / mean | draw worst / mean | cast per ray, mean | DDA steps per ray |
|---|---|---|---|---|---|---|
| 4, 16x16 | 128,505 / 115,318 | 4,013 | 85,467 / 72,139 | 40,244 / 38,904 | 2,254 | 5.1 |
| 4, 32x32 | 153,625 / 125,645 | 3,339 | 109,136 / 83,460 | 40,088 / 38,583 | 2,608 | 8.9 |
| 2, 16x16 | 219,850 / 195,401 | 4,035 | 169,292 / 144,248 | 50,445 / 46,856 | 2,254 | 5.1 |
| 2, 32x32 | 266,248 / 215,984 | 3,361 | 214,868 / 166,727 | 47,712 / 45,633 | 2,605 | 8.9 |

`ARCADE_RUNTIME_API_V4.md` "As built" has slightly older totals (128,963 / 154,061 / 220,810 / 267,164).
These are the worst of 16 poses, not a searched worst case (stage 1).

Doom's figures for its old cast are 2,282 / 2,667 T per ray and for its exact cast 1,255 / 1,436. Leap matches the old figures closely. If the new
cast ports at Doom's cost, the 4 px mean saving would be about 32k T (16x16) or 37k T (32x32). That is arithmetic, NOT measured on Leap.

## 2. Billboards (one, drawn at its asset's height, 3 cells away)
4 px: 16x16 14,675 T; 32x32 39,842 T. 2 px: 23,260 / 62,240 T.
A Vaults wraith 1 cell away in the longest corridor: `ray_render` 196,886 T against 124,835 T without it (about 72,000 T). At 80/256 of a cell: 196,897 T.

## 3. Vaults (`tests/arcade-m8-vaults-perf.mjs --sweep`, budget 234,752 T)
| run | whole tick median / 95th | over budget | worst `ray_render` (billboards) | PROC FRAME median / mean |
|---|---|---|---|---|
| win (1,433 ticks) | 156,742 / 185,490 | 8 | 222,788 (94,495) | 18,997 / 19,436 |
| lose (389 ticks) | 149,434 / 173,230 | 6 | 179,845 (44,993) | 14,925 / 19,190 |

The first 3 ticks of each run (boot HUD paint) are excluded. The five largest ticks of each run were broken down: the three largest in each are scene
changes (RT_CLS, RT_PLANLOAD, RT_LOADMAPPTR). The other ticks over budget were not broken down.
Sweep of 5,597 poses: walls only worst whole tick 145,321 T, 0 over; all 16 billboards worst 254,618 T, 11 over (the game never shows all 16:
it hides what is more than 7 cells away).

## 4. Facts that replace the Doom note's UNVERIFIED items
- **Near billboards:** `HGT` is 48 for distance index <= 32 (up to about 1.03 cells), so a billboard stops growing there. Cost and look are the same
  at 1 cell and at 80/256. Doom's growth from 0.9 to 0.26 cell does not happen in v4. The largest case for a 32x32 asset was not measured.
- **Rejected when near:** `tx < 64` (1/4 cell) is not drawn, and then `BB_TAB` is "not drawn". (As measured; fixed later the same day, section 5.)
- **Sampler:** `u = floor((xc - L) * ustep / 256)`, `xc` the ray's centre pixel. The first source column sampled depends on where `L` falls against
  the ray grid; it is not fixed at column 0. Doom's "draw from column 0, empty right margin" rule does not carry over as stated.
- **No draw budget** and no sprite cost table in `raybb.asm` (`skip.asm` is the 2D sprite skip analysis). Every shown, drawable billboard is drawn.
  Stage 4 item 3 is not needed unless a budget is added.
- **Interrupt:** `isr.asm` saves AF; when a sound plays, `SND_TICK` also saves BC, DE and HL. A grep of `sound.asm` found no use of IX, IY or the
  alternate set. IM 1. `ray_render` saves IX, IY, AF' and the alternates. `bb_draw` uses IX, IY and the alternates.
- **Map and RAM:** map 32x32, stride 32, at `$EA00`. Self-modifying routines are copied to `$5B00` (limit `$6000`).
- **Room:** the runtime is 15,586 of 16,384 bytes (**798 free**). This limits stages 2 and 3; Doom's cast uses four loop copies and more tables.
- **Cast:** per-ray `axis` (normalise, reciprocal lookup) for both axes, per-frame generated multipliers, DDA in RAM with patched deltas.

## 5. BUG (FIXED 2026-11-27, branch `ray-fix-near-bb`): a Vaults wraith in melee is invisible and cannot be shot
**Fixed in the runtime** (option (b) below, owner-approved): `ARCADE_RAYCASTER_CONTRACT.md` section 3, "Near billboards"; as built, cost and
what the fix does not cover (a wraith whose centre is on or behind the viewer plane): `ARCADE_RUNTIME_API_V4.md`, "As built: near billboards".
The numbers elsewhere in this file are from the runtime **before** the fix (sizes: now 15,593 bytes, 791 free). The text below is as found.

`MOVEEN` steps toward the player until both axis distances are at most `ESTEP` = 28, so at most about 40/256 away. The runtime does not draw below 64.
`SEEN` is then -1, so `SHOOT` skips it, while `HIT` still hurts the player.
Reproduced on the real v4 runtime by placing an awake wraith 220 units ahead of a player who does not move (values written to memory, ticks sampled
every 4th): drawn at depth 164 and 108; not drawn from distance 52 onward; health went from 90 to 50 by tick 100 with the wraith not drawn.
Same kind of fault as Doom's "imps vanish and still hit" (lessons 5.4), from a different cause. **Not fixed** (stage 0 changes no code).
Options: (a) Vaults only: wraiths stop at 96 or more; the player can still walk into one, so also keep the player out or push the wraith back;
(b) runtime: draw billboards nearer than 64 with their distance clamped to 64 (cost is that of a 1-cell sprite; the contract's near rule, the JS
reference and the tests change; a sprite whose centre is behind the viewer stays rejected).

## 6. Stills
`docs/img/arcade/ray-baseline/`: `start`, `corridor`, `corner`, `wraith-far` (5 cells), `wraith-near` (1 cell), `wraith-melee` (80/256).
Real v4 `ray_render` on the compiled Vaults, one billboard placed by writing `SPR_TAB`. Scaled 3x.
The last five use the longest empty run along +x: position (2944, 7040), angle 0 (`corner`: 32). `start`: (640, 7296), angle 34.

## 7. Newer Doom findings (after the lessons note; for stage 1)
- `SPIKE_FUZZ50_RESULTS.md`: random interrupt fuzz found a bug the exhaustive every-instruction test missed, because that test never set up the
  register and background values that triggered it. The stage 1 interrupt test should vary registers and backgrounds, not only the injection point.
- `BUILD_SPEEDUPS.md` 9 and 10: parallel mutant jobs need separate build directories; a mutant that fails to build is refused, not "caught"; run a
  non-cartridge build after moving code between regions.

## 8. Still open
Searched worst pose (stage 1); the largest near 32x32 billboard; cost of the new cast in Leap's memory layout; whether Doom's cast gives v4's pixels
on near-axis rays; contention and real hardware.
