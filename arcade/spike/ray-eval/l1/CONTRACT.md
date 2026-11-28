# L1: ceiling / floor attribute bands per cell row (contract, committed before any measurement)

Plan: `docs/ARCADE_RAY_EVALUATION_PLAN.md` section 4 (Look), runbook stage 3 item 1. TSRun only. No production file changes: the experiment
patches a COPY of runtime v4 in a throwaway tree under `l1/build/` (ignored by git). These limits are not changed after the first
measurement (the owner may replace them).

## 1. The change
The 3D window is 16 x 12 attribute cells. v4 gives rows 0..5 `attr_top` and rows 6..11 `attr_bottom` (Vaults: `$05`, `$0D`). L1 takes one
attribute per cell row from a 12-byte table `BAND_TAB` (row 0 = top). In this spike the table is in the runtime ROM and `view_desc`'s two
attribute bytes are ignored; how a game would supply it is a production question (estimate only, not built).
The writer is the one used at boot (both files) and on a view switch (one file now, one deferred). The `BG_ATTR` reset of a switch off is
unchanged.

## 2. Candidates (fixed now). Attribute = BRIGHT * 64 + paper * 8 + ink; ink is cyan (5) in every row, as in Vaults
Rows 0..5 are above the horizon, rows 6..11 below.

| id | rows 0..11 (hex) | idea |
|---|---|---|
| v4 | 05 05 05 05 05 05 0D 0D 0D 0D 0D 0D | today: black ceiling, blue floor |
| hz | 05 05 05 05 05 05 05 0D 0D 0D 0D 0D | a black horizon band on the floor side (1 row) |
| near | 05 05 05 05 05 05 0D 0D 0D 0D 4D 4D | v4 with a bright near-floor strip (2 rows; BRIGHT also brightens the wall ink there) |
| ceil | 0D 0D 0D 0D 05 05 05 0D 0D 0D 0D 0D | blue ceiling, black horizon (2 rows above, 1 below), blue floor |
| fog | 0D 0D 0D 0D 05 05 05 25 25 25 25 65 | Doom spike I's chosen B moved to cyan ink: blue ceiling, black horizon, green floor, bright last row |

Doom's rejected ideas are not repeated: no red floor, no floor that starts 16 rows below the horizon, no blue floor beside a blue ceiling
without a black band between them.
Rule: no BRIGHT with ink 0 or paper 0 (bright black; TSRun shows it grey), no FLASH. Checked by the tool for every candidate.

## 3. Pass limits
1. **Picture, bit exact:** on all E0 poses (3 lists x 400, colw 4 and 2), the window's bitmap pre-filled with garbage and the window's
   attributes pre-filled with garbage and then written by the copy's own writer: all 1,536 bitmap bytes and all 192 attribute bytes equal the
   JS reference (`castFrame` + `drawWalls`, attributes from the candidate's table); nothing else in the display file changes. Every candidate.
   The same for every frame of both walks and the stills at colw 4 (the pictures the owner sees are JS pictures).
2. **The check can fail:** with a copy whose table has one wrong byte, and with a copy whose writer leaves the last row out, check 1 reports
   differences.
3. **Free per frame:** `ray_render` T on every E0 pose (cold, e0's method) equals the unpatched copy's: difference 0 T on every pose. In the
   two Vaults runs, no instruction writes a window attribute byte (either file) except the boot writer and the view switch's writer; at every
   ray tick both the shown file's window attributes equal the table.
4. **One-off costs:** the boot's attribute writing is not slower than v4's; the view switch's writer for one file costs at most 1,000 T more
   than v4's. Both are measured and reported.
5. **ROM:** `RT_END` rises by at most 64 B (the 12-byte table included). **RAM:** 0 B.
6. The unpatched tree's runtime image is byte-identical to production v4.

## 4. Reported without a limit
Swim and flicker (E0 look metric; guard: WIN moving not above v4's 19.45 %; the metric's blind spots are in `look/RESULTS.md` section 4).
Stills, a billboard still (billboards take the row's colours), and a blind A/B page. The look itself is the owner's decision.

## 5. Time box
Half a session.
