# S3: near billboards in v4 (contract, committed before any S3 measurement)

Plan: `docs/ARCADE_RAY_EVALUATION_PLAN.md` section 4 (S3); Doom lesson 3. TSRun only (no contention, no real hardware), interrupts off for
direct `ray_render` calls. No production file changes: any prototype patches a COPY of runtime v4 in a throwaway tree under `s3/build/`
(ignored by git; method of `l1/tree.mjs`). These limits are not changed after the first measurement (the owner may replace them).
The invisible melee wraith (billboards below tx 64) is NOT fixed or changed here: that choice is the owner's.

## 1. Measurement (production v4, before any option)
Every render counted is compared with the JS reference (`castFrame` + `drawWalls` + `drawBillboards` of `arcade/tests/m8-common.mjs`):
the window bytes (pre-filled with garbage) and `BB_TAB`.

- **M1, one billboard, no wall occlusion.** An open 32 x 32 map (outer ring only), the viewer in the middle. "Added T" = `ray_render` with the
  billboard minus `ray_render` of the same pose without it, both with every multiply cache and the quadrant cold.
  Assets: Vaults' wraith (16 x 16, frame 0), the same scaled 2 x to 32 x 32, random 16 x 16 and 32 x 32 art (`randomAsset`, to show how
  much the art matters), and 32 x 48 (the tallest the format accepts: the true largest case).
  Depth (tx, 1/256 cell): 64, 96, 128, 192, 256, 264, 320, 384, 448, 512. Screen offset of the centre from the middle column (pixels):
  0, +-16, +-32, +-48, +-64, +-80, +-96. Viewer angles: 0, 13, 32, 77, 128, 201. Column widths 4 and 2.
  A world position is integer, so the nearest reachable tx that is not below the target is used and recorded.
- **M2, real Vaults frames.** Every `ray_render` of the recorded win and lose runs on the real game: pose, `SPR_TAB` and the map array are
  captured, then replayed in order on one machine. The replayed T is compared with the T measured inside the running game. For the costliest
  frames: each billboard alone and added one at a time, to show how costs add up.
- **M3, forced Vaults pictures.** 1 to 5 wraiths in front of the viewer in Vaults' maze at about 64, 128, 256, 384 and 512.

## 2. Options
- **C, clamp the drawn size:** `hgt` (which sets the drawn height, width and floor line) is limited to a cap; `tx` is unchanged for the
  depth test, the draw order, the centre column, the 1/4 cell rejection and `BB_TAB`. Caps: 32 (size as at 1.5 cells), 24 (as at 2 cells).
- **G, 8 px grid for near billboards:** one source sample per screen byte instead of two (colw 4) for billboards nearer than a threshold.

An option "could" gain if, from the measured costs (C: from the prototype or the M1 table; G: from instruction counting, marked as an
estimate), it saves at least **5,000 T on at least one real frame of M2**. At most one option is prototyped, only if it could.
"No option is worth building" is a valid result.

## 3. Pass limits for a prototype
1. **Bit exact** against a JS reference of the changed rule (window bytes and `BB_TAB`): all M2 frames, all M1 cases (assets wraith 16 and
   32), and at least 2,000 random scenes (random maps, poses, instances, assets) per column width. For billboards the cap does not reach,
   the reference is the unchanged one.
2. **The check can fail:** the unchanged reference must disagree with the copy on some cases, and the changed reference with production.
3. **ROM:** `RT_END` rises by at most 32 B. **RAM:** 0 B.
4. The unpatched tree's runtime image is byte-identical to production v4.
5. **Speed (plan section 2):** counts as a gain only if, on the Vaults runs with the copy runtime, the worst `ray_render` falls by at least
   5,000 T, or the whole tick's 95th or worst play tick falls by at least 5,000 T, or the ticks over 234,752 T fall. Also reported: how many
   real frames save 5,000 T or more, and the added T on frames where the cap changes nothing.
6. **Cost reported:** every picture change; how many real frames differ in `BB_TAB` (what `SEEN` / `DEPTH` read) and in game state.

The E0 pose set is walls only, so no billboard option can change it. The look is the owner's decision. Time box: half a session.
