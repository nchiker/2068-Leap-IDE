# S1: Doom's "difference DDA" cast in a copy of runtime v4 (contract)

Written before any measurement of the new cast (no T of it had been taken; only v4's E0 figures and Doom's reports were read).
Plan: `docs/ARCADE_RAY_EVALUATION_PLAN.md` sections 1, 2, 4 (row S1) and 9; runbook stage 2. Throwaway spike: new files only, in this
folder; the runtime that is changed is a copy (`s1/ray.asm` replaces `ray.asm` in a throwaway tree under `s1/build/`). The limits below are
not changed after the first measurement (the owner may replace them). Time box: about two sessions; "not shown" is a valid result.
All figures are emulator figures (TSRun exact T-states; Fuse 1.9.1's contention model). No real TS2068.

## 1. What is built
The v4 cast keeps its interface (`ray_render` -> `ray_cast` -> `ray_one`, the same `RAY_HHR` / `RAY_PIR` / `RAY_DISTL` / `RAY_DISTH`, the
same `rw_column` composer and row chain, the same billboards). What changes is taken from Doom spike H (`spike-h/v7/hray.asm`,
`hbuild.mjs`, `hmodel.mjs`), rewritten to Leap's conventions:
1. **One accumulator in the DDA loop**: `diff = sdx - sdy` (16 bits, IX). `diff < 0`: x step, `diff += dx`; else y step, `diff -= dy`; the
   carry of the 16-bit add is the sign of the new diff and selects the next block. The deltas are registers (DE = dx, BC = -dy), so
   nothing in the loop is patched per ray (v4 patches four immediates per ray). The step opcodes are still patched per quadrant.
2. **Leap's map stays**: 32 x 32, stride 32, at `$EA00`. An x step is `INC L` / `DEC L` (a row never crosses a page: the ring stops every
   ray in column 0 or 31); a y step is `L +- 32` with the carry into H. Page-per-row is measured only if stride 32 loses most of the gain
   (plan row S1), and only on paper if the RAM is not there.
3. **Hit distance**: Doom computes `sd0 + (k - 1) delta` from the cell count k. Here the first build keeps `sdx` in IY (one more 16-bit add
   per x step) and derives `sdy = sdx - diff` at a y hit; a multiply-by-k variant may be measured as an alternative.
4. Optional, each measured separately if time allows: Doom's 8-bit first-step multiplier for deltas below 512 (the per-frame generated
   multiply routines of v4 stay otherwise), cheaper per-ray bookkeeping.

## 2. Limits (fixed now)
### (a) Same pictures
1. **Rule**: the reference is `castFrame` / `drawWalls` of `src/tools/raycast-ref.js` (re-exported by `arcade/tests/m8-common.mjs`). v4's
   per-axis rule stays exactly as it is: a direction component v is normalised (w = |v| << e in 2048..8191), D = RECIP[w >> 4] << e, step
   min(D, 32,767), first side distance min(65,535, floor(m D / 256)); v = 0 gives step 32,767 and side distance 65,535. **No near-axis ray is
   treated differently**; Doom's own rule (D = RECIP[|v| >> 4] with no exponent) is NOT used, because it gives other deltas whenever
   |v| < 2,048.
2. **The only transformation**: a first side distance above 32,767 is replaced by a value in 32,512..32,767 before the loop, so that `diff`
   always fits 16 signed bits. Argument (checked, not assumed): such a distance needs D > 32,767, i.e. |v| < 32 (4.12); then the other
   component has |v'| >= 4,088, its delta is at most 257, and its side distance stays below 30 x 257 + 257 < 8,000 before the ray hits the
   array's ring; so in the reference that axis never steps before the hit, and with the clamp it never steps either. The same holds for the
   reference's 65,535 of v = 0. With every first side distance and every step at most 32,767, `|diff| < 32,768` holds after every step,
   and the carry equals the reference's `!(sdx < sdy)` (ties go to y, as in v4).
3. **Checks**, every one must show 0 differences (no pose, ray or byte is excluded; a difference is a FAIL, not a footnote):
   - the E0 set (`e0/poses.json`: 3 lists x 400 poses x colw 4 and 2 = 2,400 renders, cold): window bytes (pre-filled with garbage), the
     four ray arrays (pre-filled with garbage), no attribute byte changed; DDA steps counted on the machine = the reference's;
   - a Z80 sweep: per list and colw at least 1,000 seeded random legal poses plus every angle 0..255 from 4 seeded positions (at least
     7,000 frames in all), same compare;
   - a JS model of the new algorithm (`model.mjs`, integer for integer as the Z80) against `castFrame` on at least 1,000,000 seeded random
     frames over the three maps and both ray counts, rays compared one by one, and the argument's bounds asserted on every ray (largest
     side distance the other axis reaches before a clamped axis would be compared, largest |diff|).
   If the new cast cannot give v4's results somewhere, the comparison is not weakened: the case is measured, characterised and reported
   for the owner's decision, and the speed figures are reported as "not counted".
4. **For information only** (not a limit): how many rays of the E0 set and of the sweep would differ if Doom's delta rule were used, so
   the owner can see what exactness costs.

### (b) Speed
- Measure: E0's cold `ray_render` (`e0/lib.mjs` `machine` / `measure`, interrupts off), all 2,400 renders, worst and mean per (list,
  colw), with the same split by program counter; plus a worst-pose search for the NEW cast (its worst poses may differ from v4's).
- **Gain** (plan section 2): on `m32` at 4 px, the mean or the worst falls by at least **5,000 T** against v4 on the same poses.
  **And** no (list, colw) of the six gets a higher worst or a higher mean than v4. Both must hold, else the result is "no gain".
- Expected (a guess, not a limit): about 250 T a ray less on `m32` (difference loop and no per-ray patching), i.e. about 8,000 T at 4 px
  and 16,000 T at 2 px on the mean, about half of that on `m16` and Vaults; 30 to 40 % of Doom's figure, because v4 already has per-frame
  multiply routines and keeps its per-axis normalisation.
- Fuse (contention, `contention/`'s method, Fuse only: ZEsarUX failed that calibration): worst and mean for the new build and v4 on the
  same poses and phases. Reported, no limit. Where hot code and tables sit is stated.

### (c) ROM, RAM, interrupts, registers
- ROM: bytes of the new cast against v4 (`runtime.sym` module sizes). It passes on the **stock** build when the runtime still fits 16,384
  bytes; if it fits only with the M1 cut (5,809 free), that is reported as the build base it needs.
- RAM: the RAM routines stay in `RAY_RAM` below `RAY_RAM_LIMIT` (`$6000`); new variables only in the unused bytes of `V4VARS`
  (`$E1AE-$E1BF`); no other RAM region is taken. Bytes reported.
- Interrupts: no DI or EI in the new code; SP balanced (the new code pushes only inside `ray_one` and pops before the loop); IX and IY are
  used inside `ray_render` only, which saves and restores them as v4 does; the ISR (`isr.asm`, `SND_TICK`) touches neither.
- No undocumented opcodes: the listing of the new code is scanned for IXH / IXL / IYH / IYL forms, `SLL` and other undocumented encodings;
  if one is needed it is declared with the documented alternative's cost measured.
- **Interrupt injection with the real ISR**: the runtime's IM 1 handler at `$0038` is entered (as the Z80 does: push PC, DI) at seeded
  random instruction boundaries inside `ray_render`, several per frame, over at least 300 frames; the state is varied, not only the
  injection point: all registers (main, alternate, IX, IY) random at entry, the sound tick active or not (`V_SFX_ACTIVE`, so `SND_TICK`
  pushes BC, DE, HL), `V_SYNC` in its request / busy / ready states, scratch variables (`R_T0`) random. Pass: pictures and ray arrays
  exact, SP, IX, IY and the alternate set as at entry.

## 3. Trust checks (required, not limits on speed)
- A **seeded fault** in the new code that the checks must catch (at least one: the y step's page carry, or the clamp).
- A **mutant batch** on the new code (at least 20: loop opcodes and branch conditions, the quadrant patch, the clamp, the hit stubs, the
  ray-start glue). A mutant that fails to build is refused, not counted; a mutant the checks do not catch is reported by name, with
  whether it is equivalent. No check is weakened to explain a miss.

## 4. What is reported (`RESULTS.txt`; this folder's instructions bar further report .md files)
Per (list, colw): worst and mean of v4 and S1 on the E0 set, the split, the per-ray cast cost, the new cast's own worst poses found; Fuse
figures; ROM and RAM bytes and the build base; the near-axis information of (a) 4; the interrupt test; the mutants; what is unproven.

## 5. What this cannot show
Real hardware. Billboards and whole-tick figures (walls only, as E0). The worst pose is the worst found, not a proven maximum. The JS model
and the Z80 share the reference's tables, so a wrong table rule would be invisible to both (the reference rules).
