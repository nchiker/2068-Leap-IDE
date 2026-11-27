# E0 look tools: results

2026-11-27. Rules and definitions: `CONTRACT.md` (committed in `2de4846`, before any swim figure; not edited since). TSRun only: no memory
contention, no real hardware. Walls only. No production file changed.

## 1. Sanity check: PASS, with limits
WIN walk, moving pairs (1,385 of 1,419), swim = anchored error:

| look | swim % | flicker % |
|---|---|---|
| S1 solid | 0.00 | 4.92 |
| S2 checker fixed to the wall | 3.68 | 30.56 |
| S3 random noise fixed to the screen | 43.00 | 2.42 |

Expected `solid < anchored < noise`: **the order is as fixed in advance.** The LOSE walk gives the same order (0.00 / 2.90 / 43.69).
Coverage (share of wall pixels that can be followed) is 75.43 % (WIN) and 70.25 % (LOSE), identical for every look, as it must be.

Diagnostic with no expected order, D1 checker fixed to the screen (16 x 12 blocks): **53.36 %**, above the noise. On turn-only pairs it is 88.22 %,
on walk-only pairs 23.48 %. A random screen pattern can score about 50 % at most (47 to 50 % on turns); a periodic one can go far above that when
the per-tick shift of a wall (Vaults turns 6 angle units a tick, several rays) is near half its period. This explanation was not tested further.
**A periodic pattern's figure depends on its period against the game's turn step.**

Flicker runs the other way (the wall-fixed checker has the most), as it should: a texture that moves with the wall changes screen pixels. Never rank by flicker.

## 2. v4 baseline
v4's default patterns (what Vaults shows):

| walk | moving | all pairs | turn only | walk only |
|---|---|---|---|---|
| WIN (primary) | **19.45 %** (1,385 pairs) | 18.17 % | 17.19 % (515) | 21.38 % (869) |
| LOSE | 16.87 % (225) | 10.66 % | 18.39 % (48) | 14.30 % (157) |

Flicker, WIN moving: 6.15 %. A later look "does not swim worse" when its WIN moving figure is not above **19.45**.
Doom's numbers (its jD 21.01 %) are from another map, walk, colour set and ray distance, so they are not comparable.

## 3. The JS picture is the real v4 picture
`verify-v4.mjs`: 1,787 frames (all 1,420 WIN, all 361 LOSE, the 6 still poses), 2,744,832 window bytes, real `ray_render` on the booted compiled
Vaults, window pre-filled with random bytes, billboards hidden: **0 bytes differ**, 0 frames differ in shown colours, 0 bytes changed in the
bitmap outside the window. 1,485 frames differ from the previous frame's reference, so the comparison is able to fail. This is a whole run of both
walks, not a sample. Window attributes: `$05` top, `$0D` bottom (cyan on black, cyan on blue; BRIGHT 0), read from both display files.
Runtime image SHA-256 `3b59ba876c12ecaa02b6870eedf9ba6908a2ede43e7a3dcf1bf31001a7084042`; `walk.json` records it.

## 4. Weaknesses of the metric (found or confirmed after measuring; the metric was not changed)
1. **Blind to screen-fixed vertical stripes.** A followed pixel keeps its sub-column inside the ray and moves by whole rays, so any pattern that
   repeats every ray (period 1, 2 or 4 px across) and does not vary down the screen scores as wall-fixed. A one-off probe (not a contract look):
   screen-fixed vertical stripes 1 px and 2 px wide score **0.00 %**; horizontal stripes 1 row high and a 1 x 1 checker both score 35.18 %.
   So the figure mostly sees **vertical** motion against the pattern. Some of this is real (walls move in whole 4-px steps, so such stripes cannot
   be told from stripes carried by the rays), but nearly-solid or vertical-only looks must not win on this figure alone. Doom's metric has the same
   construction; its "vertical-only patterns are the most stable" result is subject to this.
2. **Solid walls score 0 by construction** (one colour for all wall pixels of a half). S1 < S2 shows nothing; the real test was S2 < S3. Doom's flat
   look scored 6 % only because its colours differ by face and distance. Less texture scores better whether or not it looks better.
3. **The sanity test is coarse.** S2 and S3 differ in spatial frequency as well as in anchoring, and D1 shows that period matters a lot. The check
   shows the metric separates two clearly different cases; it does not show that it ranks looks that are close.
4. **S2 is drawn from the same geometry the metric follows**, so 3.68 % is close to the floor for that pattern (ray and row rounding only). A Z80 look
   computes its texture position with integer steps and will carry its own error.
5. About a quarter of wall pixels are not followed (new faces, faces one ray wide, rows leaving the window). Silhouette changes are not counted.
6. Geometry cross-check: the true half height `ht` agrees with the drawn `hh` (`floor(min(48, ht))`) within 1 row except for 95 of 45,440 WIN rays
   (2 rows at most; v4's quantised distance). The raw `u` leaves [0, 1] by at most 0.039 before it is clamped. Cell and side equal the reference's on
   every ray (asserted).
7. Billboards are not in any figure or picture. An L4 comparison (billboard art) needs frame sets that include them; the tools accept any pictures,
   but the swim figure follows wall pixels only and would count a billboard over a wall as change.

**How to use it:** a guard ("is not worse") and a way to catch screen-fixed patterns that move vertically, beside the owner's blind A/B, which decides.

## 5. Tools and how to rerun
From the repository root (`git submodule update --init tsrun` first). Output goes to `arcade/spike/ray-eval/look/build/` (ignored by git).

```
node arcade/tools/build-runtime-v4.mjs
cd arcade/spike/ray-eval/look
node record-walk.mjs --check          # walk.json is what a new recording gives (without --check: rewrite it)
node verify-v4.mjs                    # section 3
node make-frames.mjs                  # frame sets of every look in looks.mjs
node swim.mjs --sanity                # sections 1 and 2; exit 1 if the order is wrong
node swim.mjs build/frames/v4.frames.json build/frames/anchored.frames.json     # any sets
node stills.mjs build/frames/v4.frames.json build/frames/solid.frames.json      # 3x PNGs, sheet.png, strip.png (labelled: not blind)
node ab-page.mjs --seed 4711 --out build/ab-sanity.html build/frames/solid.frames.json build/frames/anchored.frames.json build/frames/noise.frames.json
node check-ab-page.mjs                # the page in headless Chrome (18 checks); needs the three sanity frame sets
```

A new look: add it to `looks.mjs`, or export `LOOKS` from another module (`make-frames.mjs --module file.mjs`). A Z80 spike writes its real
pictures with `writeFrameSet` (`lib.mjs`): `windowColours()` of its display file, one frame per `walk.json` row (with the row's map) and one per
`stillPoses()`. The plan's rule 4 (bit-exact against a JS reference) is the spike's own job; `verify-v4.mjs` covers v4 only.

`walk.json` is tied to the runtime and game it was recorded from. Keep it fixed while looks are compared; if Vaults or its runs change, record
again and measure every look again (frame sets from another walk are refused).

## 6. The A/B page
One static HTML file, opened from disk. One trial per pair of looks (`--repeats N` for more); trial order and sides come from the seed. Each trial:
the six stills side by side and three 90-frame walk segments played in step (15, 7.5 or 3 frames/s, single step). Reveal opens when every trial has
a pick, locks the picks, and gives a text with the mapping, picks, notes and swim figures (shown only then).
- The blinding assumes an honest viewer: names are scrambled in the file, not encrypted. Give the viewer only the HTML file, not the command, the
  seed or the labelled stills sheet. Looks that are easy to recognise (v4) are not blind to someone who knows them.
- One trial per pair is one judgement; use `--repeats 2` or more when it matters.
- Checked in headless Chrome: 18 of 18 (the revealed mapping was compared with the pictures actually on screen). Firefox, timer accuracy at 15
  frames/s on a real display, and the clipboard button were not tested.

Not part of this work: the other E0 items (searched pose set, perf split, byte and RAM reports, contention figure).
