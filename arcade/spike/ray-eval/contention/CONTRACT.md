# E0 contention: v4 `ray_render` under emulators that model memory contention (contract)

Written before any measurement (no frame time of this harness had been taken on any emulator; only emulator sources were read).
Plan: `docs/ARCADE_RAY_EVALUATION_PLAN.md` section 3, "Contention figure". Throwaway spike: new files only, in this folder. The limits
below are not changed after the first measurement (the owner may replace them). Time box: one session.

**Every figure is an emulator's model. No real TS2068 was measured. Nothing here is a hardware figure.**

## 1. The models, as read from the sources on this machine
| | TSRun (pin 6ccf56e) | Fuse 1.9.1 (`~/fuse-build`, libspectrum `~/libspectrum-build`) | ZEsarUX 13.0 (`~/zesarux-source`) |
|---|---|---|---|
| frame | 58,688 T (262 x 224) | 58,688 T (262 x 224; `timings_frame_timex_scld_60hz`) | 69,888 T (312 x 224, the 48K frame) |
| contention | none | the 48K (Ferranti) pattern 6,5,4,3,2,1,0,0 | the 48K pattern ("TODO timex. Hacemos como 48k", `contend.c`) |
| first delayed T after the interrupt | - | 9,168 (top-left pixel 9,169) | 14,335 |
| window | - | 128 T of each of 192 lines | 128 T of each of 192 lines |
| memory | - | home RAM `$4000-$7FFF`, and DOCK / EXROM chunks there (`scld_set_exrom_dock_contention`); `$8000-$FFFF` home RAM uncontended | every access to an address `$4000-$7FFF`, whatever is mapped |
| cycles delayed | - | M1, memory read / write, and internal cycles with a contended address on the bus | the same (`contend_read*`, `contend_write_no_mreq`) |
| I/O | - | ULA ports are `$F4`, `$FE`, `$FF`; 48K I/O pattern | 48K I/O pattern |

The binaries are assumed to be built from those source trees; the calibration of section 4 tests that the stated memory model is what each
binary does. Fuse has the TS2068's frame length; its contention pattern is still the Spectrum 48K one. Whether the TS2068's SCLD delays the
Z80 in this way at all is not known from anything in this repository.

## 2. What is timed
- One harness (`harness.asm`), the same cartridge bytes on all three emulators for a list and column width (only the phase delays differ
  between a build for a 58,688 T frame and one for 69,888 T). It runs on runtime v4 as the game's FRAME routine and never returns.
- Per sample: set the pose, set the cold cache state of E0 amendment 1, `EI; HALT; DI`, a delay for the phase, then `MSTART: CALL call_hl`
  (`call_hl: JP (HL)`, HL = the target), `MEND:`. Time = T from `MSTART` to `MEND` minus 21 (CALL + JP (HL)); for `ray_render` this is E0's
  `callRoutine` figure. Interrupts are off while timed. The harness is in `$8000-$9FFF` (uncontended), the stack in chunk 7.
- After `MEND`, untimed: a position-dependent 32-bit checksum (two 16-bit sums) of the 1,536 window bytes of the file drawn into and of
  the four ray arrays.
- Reading the time: TSRun `machine.tstates` at the two PCs (single step). Fuse: debugger breakpoints that print `spectrum:frames` and
  `ula:tstates`, then `continue`. ZEsarUX: breakpoint actions `reset-tstatp` at `MSTART`, `printe TSTATESP` at `MEND` (and `TSTATES` at
  `MSTART`, the phase). Headless, no sound, each run under a timeout.
- Fuse: the E0 set, all 400 poses of every list at colw 4 and 2, 8 phases spread over the frame; and 64 phases for the worst-total pose of
  every (list, colw). ZEsarUX runs at real speed, so it gets a fixed subset: per (list, colw) the pose tags `spike16`, the pose that is
  worst on TSRun, the 8 poses with the largest Fuse time (worst phase), and every 10th pose of the list; 4 phases over its frame.

## 3. Variants (attribution)
Each is a copy of runtime v4 with only address constants changed (assembled into `build/`; no production file is touched). Chunk 5
(`$A000-$BFFF`) is switched from DOCK to home RAM by the harness before `ray_boot` is run again; all game data is in chunk 4.
| variant | screen (window) | `RAY_RAM` (row chain, DDA loop, multiply routines) |
|---|---|---|
| `stock` | `$4000` / `$6000` (contended) | `$5B00` (contended); runtime bytes equal to `arcade/build/v4` |
| `uncontended` (the control) | `$A000` | `$B800` |
| `code-moved` | `$4000` / `$6000` | `$B800` |
| `screen-moved` | `$A000` | `$5B00` |
A relocated screen always draws into one file. `uncontended` executes the same instructions as `stock`, and runs from and touches only
ROM chunks 0-1 and 4 and uncontended RAM.

## 4. Pass limits (all in T, exact; a frame time from an emulator counts only if every limit for it holds)
1. **TSRun, harness = E0:** every sample of every variant takes exactly the T that E0's `renderAt` measures on stock v4 for that pose, cold.
2. **TSRun, the control is uncontended:** in `uncontended`, no opcode fetch, read or write between `MSTART` and `MEND` touches
   `$4000-$7FFF` (checked on every access of every sample), and no I/O instruction is executed; in `stock` there are such accesses.
3. **Control on Fuse and ZEsarUX:** every `uncontended` sample takes exactly the TSRun T (difference 0 at every phase). Then `stock` minus
   TSRun on that emulator is its contention model's cost and nothing else. If this fails on an emulator, its frame time is reported as not
   trustworthy and no contention figure is taken from it.
4. **The harness detects a known difference** (calibration routines, timed through the same marks, run in every cartridge):
   a. `cal_a`, a loop in uncontended memory, and `cal_n`, the same with 100 extra NOPs: `cal_n - cal_a` = 400 T exactly on all three, at
      every phase, and `cal_a` equals its hand count.
   b. `cal_c`, the same loop as `cal_a` with its data in contended RAM: TSRun equals `cal_a`; on Fuse and ZEsarUX every sample equals a
      prediction made in JavaScript from section 1's table and the sample's start T in the frame (difference 0).
5. **Pictures:** every sample's checksum on every emulator equals the checksum of the JS reference (`castFrame` + `drawWalls`, the ray
   arrays). On TSRun the window bytes and ray arrays are also compared byte for byte. A cartridge built with a fault (one window byte
   changed after the render of one sample) is detected on every emulator.
6. **Complete and repeatable:** each run yields exactly the expected number of records; one `stock` cartridge per emulator is run twice
   and gives the same pictures; per-sample time differences between the two runs are reported (0 expected where the start phase is equal).

## 5. What is reported
Per emulator, list and colw: TSRun worst and mean, the model's worst (over poses and phases) and mean (per-pose mean over phases), the
per-sample difference (min / mean / max, and percent), the spread over phases for a pose, and the split from `code-moved` and
`screen-moved` (they need not add up). The ZEsarUX figures are of a subset and of a 69,888 T frame; the contention window is a smaller
share of its frame than of Fuse's (24,576 T of 69,888 against 24,576 T of 58,688).

## 6. What this cannot show
Real hardware. Which model is right. Billboards, game logic, HUD, sound and the frame interrupt (walls only, interrupts off, as in E0): no
whole-tick figure. The worst phase is the worst of the sampled phases. The worst pose under contention is searched only inside the E0 set,
which was chosen for uncontended time.
