# L2: 1 px dark seam where cell or face (optionally half cell) changes between adjacent rays (contract, committed before any measurement)

Plan: `docs/ARCADE_RAY_EVALUATION_PLAN.md` section 4 (Look), runbook stage 3 item 2. Source of the idea: Doom `SPIKE_K_RESULTS.md`,
`spike-h/v7/tex-k.mjs`. TSRun only. No production file changes: the experiment patches a COPY of runtime v4 in a throwaway tree under
`l2/build/` (ignored by git). These limits are not changed after the first measurement (the owner may replace them).

## 1. The pixels (JS reference: `l2/ref.mjs`)
For ray j of a frame, from the reference's own integer cast (`frameSetup`, `axisRef`, the DDA of `castFrame`):
- `c` = the hit cell's index in the 32 x 32 array (0..1023); `s` = the side that was hit (0: an x step, 1: a y step);
- `perp` = the reference's distance; O = the other axis (y when s = 0, x when s = 1); `sdO` = O's side distance at the hit, `DO` = O's step as
  the DDA uses it (`min(D, 32767)`; 32767 when the ray's O component is 0), `negO` = O's component is negative (false when 0);
- `N = (sdO - perp) mod 65536`; **q = [N > floor(DO / 2)] XOR negO**. This is "which half of the face" in the runtime's integers
  (q = 1: the half with the lower coordinate along the face). It is not the float geometry: where a step is capped at 32767 or a side distance
  at 65535 (rays within about half a degree of an axis) it can differ. The tool counts disagreements with the float `u` of `look/lib.mjs`.
- id(j) = (c, s) in variant **A** (cell and face), (c, s, q) in variant **B** (also half cells).
- **Seam:** ray j >= 1 with id(j) != id(j - 1). **Ray 0 never has a seam.**
- **Pixels:** the window is the v4 picture (`drawWalls`, patterns `PAT` or the view's), then for every seam ray j the pixel column
  x = j * colw (the ray's leftmost pixel) is cleared (bit 0: the cell's paper) in every window row r with d < hh[j]
  (d = 47 - r above the horizon, r - 48 below). Nothing else changes. Attributes are v4's.
On a wall pattern whose bit there is already 0 the seam changes nothing in that row (e.g. sparse dithers).

## 2. Pass limits (each variant)
1. **Picture, bit exact:** on all E0 poses (3 lists x 400, colw 4 and 2), window pre-filled with garbage: window bytes equal the JS reference;
   the ray arrays equal the reference's; no attribute byte and nothing outside the window changes. The same for every frame of both walks and
   the stills (colw 4).
2. **The check can fail:** at least two seeded faults in the copy (one of them subtle: variant B without the `negO` flip; and ray 0 allowed a
   seam) each give differences in check 1.
3. **Speed:** `ray_render` worst and mean per (list, colw), cold, e0's method, against the unpatched copy: each rises by at most
   **10,000 T at 4 px** and **20,000 T at 2 px**.
4. **ROM:** `RT_END` rises by at most 200 B (fits the 639 B free after `RT_END`). **RAM:** at most 8 B, all in the free `$E1AE-$E1BF`
   (M4 audit). No `DI`, no self-modifying code, no new use of IX / IY / alternates.
5. **Swim guard:** WIN walk, moving pairs, not above v4's 19.45 % (E0 look metric, not changed).
6. The unpatched tree's runtime image is byte-identical to production v4.

## 3. Reported without a limit
The share of wall pixels that differ from v4, stills, blind A/B page (the owner decides the look). Not run: mutant batches, interrupt
injection, whole-tick budget, ZEsarUX / Fuse.

## 4. Time box
Half a session. "Not shown" is a valid result.
