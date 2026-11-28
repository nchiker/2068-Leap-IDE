# E0 review: is the v4 worst-pose set a fair judge?

I reviewed `arcade/spike/ray-eval/e0/` by reading `ray.asm` (v4) and the e0 code, then re-searching with other methods. All figures are exact
TSRun T-states, cold, walls only, as in e0. **The review was cut short on the coordinator's instruction** (less testing on this project). The
sweeps for m32 / Vaults / m16 at colw 4 and two proxy rows (Vaults) never ran. The scripts are here; `build/` is git-ignored.

## Verdict
**The set is good enough for before / after speed figures of v4 and of changes to v4's own code, compared pose by pose.** Its recorded worst
total and cast were reproduced exactly, with nothing above them, by an independent full-fraction search on three of the six (map, colw)
configurations. The likely shortfall against the true v4 worst is a few hundred T (about 0.1 %). It is **less fair to a different cast**
(for example the Doom DDA port): for such a cast the set's worst can sit 0.1 to 1.3 % under that cast's own worst. That is fine for rough
figures. A worst-case budget for a new cast needs a re-search with that cast's own costs.

## Findings, ranked by consequence
1. **The set is ranked by v4's own cost weights.** A y step costs 108 T and an x step 82 T (the fitted model weights match the hand count
   exactly), so the searched worst poses favour y-heavy views. On m16 the set holds only 80.6 % / 81.9 % (colw 4 / 2) of the most x steps
   found in one frame. Vaults is at 95.9 to 97.7 % on x and y steps, and m32 at 98 to 100 %. Total DDA steps are at 97.9 to 100 % everywhere
   (`coverage.mjs`). On two proxy casts (v4's model with only the step weights changed: symmetric 43 / 43 T like the Doom loop, or x and y
   swapped), the set's worst falls short of a short search's worst by 0.5 % / 1.3 % (m16 colw 4), 0.6 % / 1.2 % (m16 colw 2) and
   0.3 % / 0.1 % (m32 colw 4) (`proxy.mjs`, model figures). So for a new cast, re-rank: refit the model on about 3,000 exact runs of that
   cast, run the dense pass and the full sweeps (here about 1 to 2 hours on 8 cores). The other option is to accept the error of about 1 %.
2. **The cold state is right for v4 but specific to v4.** Checked on 1,800 (previous pose, pose) pairs: a warm frame never costs more
   than the cold one, and it equals the cold one whenever the previous frame shares no cache (`check-cold.mjs`). Cold minus warm is up to
   4,103 T. A cast with other caches, or none, needs its own worst predecessor state; comparing cold v4 with a warm new cast is off by up to
   4k T.
3. **The fraction surface is needle-like.** On the model, the best value of one (cell, angle) over all 65,536 fraction pairs is a median of
   1.2 to 3.9k T and at most about 9.7k T above its best on a grid. A 34 x 34 grid is no better than e0's 6 x 6 one
   (`gap6.mjs`, `gapstudy.mjs`). e0 got there by refining fractions and climbing, not with its grid. Restarting a climb from e0's poses will
   therefore not find a new cast's worst.
4. **The model has a small bias.** Exact minus model, for a model fitted the e0 way: random poses -540 .. +137, e0's worst poses -44 .. +119,
   hand poses -78 .. +244 T (it under-rates some edge cases, probably the saturating paths). At the top of the sweeps it was -42 .. +11.
   This is too small to hide a pose more than about 250 T above the record (`model-bias.mjs`).
5. **The e0 harness has no real flaw.** The picture check, the step check and the split check hold. Its picture check covers the display
   file and the ray arrays, not other RAM, and only the 2,400 renders of the set (as e0 says).

## Re-search results (method: a dense 34 x 34 model grid over every cell and angle, then all 65,536 fraction pairs on every pair within 1.5 x the largest grid gap of the record, then exact TSRun runs within 400 T of the record)
| config | total: record / found | cast: record / found | draw: record / found | pairs swept, exact runs |
|---|---|---|---|---|
| m32 colw 2 | 316,338 / 316,338 | 262,491 / 262,491 | 53,960 / 53,960 | 547, 4,518 |
| m16 colw 2 | 259,990 / 259,990 | 206,252 / 206,252 | 53,601 / 53,601 | 852, 7,214 |
| Vaults colw 2 | 260,296 / 260,296 | 206,527 / 206,527 | 53,764 / **53,787 (+23)** | 1,183, 10,473 |
| colw 4 (all maps) | not run (stopped) | | | |

- Gap tail check: on 300 (cell, angle) pairs below the sweep threshold (m32 and m16 colw 2), the best full model value was 5.2k to 5.4k T under
  the record. None came within 400 T.
- Simulated annealing on exact T from random starts (16 chains of 40,000 steps, m32 and Vaults colw 2) ended 0.8 to 10 % under the records.
  One chain hit e0's Vaults colw 2 cast worst exactly. Searching without a model does not work on this surface, and it found nothing above.
- **Worse pose found:** only one, and only on draw. Vaults colw 2 (3398, 5064, angle 217): draw 53,787 against 53,764. It is in
  `supplement.json`; `node rerun.mjs` re-measures it with e0's checks (picture bit for bit, DDA steps, split against callRoutine): PASS.

## Files
`rlib.mjs` (shared; imports `../e0/lib.mjs` and `../e0/model.mjs` read-only), `dense.mjs` / `run-dense.mjs`, `cand.mjs`, `sweep.mjs` /
`run-sweep.mjs` / `run-sweeps.mjs`, `summarize.mjs`, `gapstudy.mjs`, `gap6.mjs`, `anneal.mjs` / `run-anneal.mjs`, `coverage.mjs`,
`proxy.mjs`, `model-bias.mjs`, `check-cold.mjs`, `pool.mjs`, `supplement.json`, `rerun.mjs`.
