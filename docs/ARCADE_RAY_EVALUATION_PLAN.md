# Ray engine evaluation plan: what frees memory, adds speed or improves the look, ranked; and a v5 fine-colour ray engine

Written 2026-11-27. Status: E0 (except contention), M4 and M1 done 2026-11-27 (section 9); the rest not run. Inputs: `ARCADE_RAY_BASELINE.md`, `ARCADE_RAY_RUNBOOK.md`,
`~/Projects/Doom/docs/LEAP_ARCADE_LESSONS.md`. "v5" is a new runtime that casts rays in SCLD mode 2 (8x1 colour).

This plan comes before runbook stages 2 to 5: experiments here are throwaway spikes, and only items that are then accepted get built
under the runbook's rules (contract, tests, mutants, showcase in an example).

## 1. Rules
1. Each experiment lives in `arcade/spike/ray-eval/<id>/` and changes a COPY of the runtime. No production file changes.
2. Its pass limit is written in its folder before the first measurement and is not changed afterwards (the owner may replace it).
3. Same inputs for all: the E0 pose set, the Vaults win and lose runs, the stage 0 stills.
4. Every speed or look result must match a JavaScript reference picture bit for bit, or it does not count.
5. A time box per experiment (half a session unless stated). Running out is a result: "not shown", with what was learned.
6. A gain predicted from Doom is never entered in the ranking. Only a Leap measurement is.

## 2. What is measured
| axis | measure | counts as a gain when |
|---|---|---|
| Memory | free bytes, separately for runtime ROM (798 now), runtime RAM, cartridge banks | >= 256 B in one of them |
| Speed | worst and mean `ray_render` on the pose set; Vaults whole tick: 95th, worst play tick, ticks over 234,752 | worst or mean falls by >= 5,000 T |
| Look | stills sheet; a recorded walk in TSRun; swim (Doom's anchored-error metric) | the owner prefers it in a blind A/B (labels hidden, order mixed) and swim is not worse |
| Cost (always) | the other two axes, what it removes or restricts, risk (interrupts off, undocumented opcodes, hardware), build effort S / M / L | |

Every item gets all three axes, so a speed gain that costs 600 bytes shows as both.

## 3. E0: measuring tools (first; everything depends on it)
- Searched worst-pose set for both map sizes, stored as a fixture (runbook stage 1 item 1). Re-record the v4 baseline on it, once.
- The setup / cast / draw split added to the perf harness (the stage 0 script was not kept).
- A byte report per module from `runtime.sym` and a RAM map report.
- A stills + blind A/B page generator, and a port of Doom's `walk-k.mjs` swim metric. First check the metric on two looks whose order is
  obvious by eye; if it gets them wrong, drop it and rely on the owner.
- Contention figure: run the v4 baseline under Fuse or ZEsarUX and record how the frame time differs from TSRun. If neither gives a frame
  time, say so and leave contention unmeasured.

The rest of runbook stage 1 (junk pre-fill, table check, mutants, interrupt tests) improves trust, not these three axes. It is required before
any experiment's code goes into production, not before the experiment. The Vaults melee bug is likewise a fix, not a ranked item.

## 4. Experiments

### Memory (run first: 798 bytes limits most other items)
Current ROM use: ray 4,610; sprite 2,540; tileops 1,893; assets 1,566; sound 815; font 768; skip 632; text 591; main 543; mode 436;
video 393; api 392; other 407. None of Doom's ray suggestions frees Leap memory directly, so M1 to M3 are Leap's own ideas.

| id | experiment | what decides it | known catch |
|---|---|---|---|
| M1 | ray-only build without `sprite` + `skip` (up to 3,172 B), chosen by the linker when no scene needs 2D sprites | which routines and tables are truly unused; bytes recovered in a build that boots and passes the ray tests | Vaults' title draws 2D sprites, so Vaults needs them or a new title |
| M2 | move boot-only code (parts of `assets`, `boot`, ray table building) out of the 16 KB into banked ROM run or copied at scene start | bytes that are boot-only; whether code can run during the copy (the map says banks hold data, never code) | needs a banking contract change |
| M3 | another size pass on v4 (`ray`, `tileops` first) | bytes found in a time box, speed unchanged | the last pass took about 1.5 KB; expect less |
| M4 | RAM audit for v4 and v5: every region's user and lifetime | free contiguous blocks, in v4 play and in a mode 2 scene | required input for v5 |

### Speed
| id | experiment | compare against | note |
|---|---|---|---|
| S1 | Doom's exact cast, in Leap's stride-32 map | cast 83,460 mean / 109,136 worst (32x32, 4 px, 16 poses; use the E0 set) | also report bytes, RAM, pixel differences on near-axis rays, IXL/IYL use. Measure with a page-per-row map too only if stride 32 loses most of the gain. 2 sessions |
| S2 | Doom's two-rays-per-byte wall draw (bitmap only) | draw 38,583 mean (4 px) | 4 px only |
| S3 | near-billboard options: distance clamp, 8 px grid for near ones | the worst Vaults picture; first measure the largest 32x32 near case | sprites already stop growing at about 1 cell, so the gain may be small |
| S4 | Vaults logic profile by subsystem, then a chaser cap | PROC FRAME mean 19,436 / 19,190 | game and compiler only, no runtime bytes |
| S5 | smaller rooms / shorter views | cast T per cell crossed, on Leap | a level design rule, not code |
| S6 | sound tick cost | worst tick with music + effect | act only if it is a real share of the frame |
| S7 | move `RAY_RAM` (DDA loop, row chain, multiply routines; 758 B) out of `$4000-$7FFF` | Fuse worst and mean on the E0 set (E0 contention) | added 2026-11-27. No gain on TSRun. Needs free uncontended RAM: M4 lists pieces of at most 768 B, from source reading, unproven. Competes with v5 for RAM |

### Look (in v4, attribute colour)
| id | experiment | cost to report |
|---|---|---|
| L1 | ceiling / floor bands per attribute row | claimed free per frame: verify, plus bytes |
| L2 | dark seams where cell or face changes | T in cast and draw, bytes, swim |
| L3 | mortar lines on walls | the same, plus any interrupts-off window |
| L4 | billboard art on 2 px units, thicker features | none expected; owner judges |
| L5 | 2 px columns, possible only if S1 / S2 free enough T | whole tick on 32x32 against the limit |

## 5. v5: fine-colour ray engine, in gated steps
Starting point: runtime v2 already has a mode 2 picture definition, a JavaScript reference (`fine-model.mjs`) and a flicker classifier
(`arcade/spike/fine/fine-check.mjs`). Doom has a working 128x96 ray window, copy routines and wall looks. v4 stays as it is: v5 is a
separate runtime, so it cannot slow or break v4 games. Each step ends with a stop / continue decision by the owner.

**What it must settle**
- Mode 2 uses both display files, so v4's page flipping goes. A back buffer needs 3,072 B (1,536 bitmap + 1,536 colour) at 16 bytes a row;
  Doom's layout uses two 2 KB planes. (Corrected from "about 4 KB" after M4.)
- Doom keeps that buffer at `$D100` / `$F100`. In v4 those areas hold cell and glyph tables, the phase pool and other data, near variables,
  the map and the stack. The unshown attribute areas (`$5800-$5AFF`, `$7800-$7AFF`) are too small alone, `$5B00-$5DF5` holds v4's RAM
  routines, and `$5B00-$5FFF` / `$7B00-$7FFF` vanish while a bank is mapped.
- Doom's own gate with 3 billboards and a back buffer (an older engine, 430 poses) was 216,076 T WITHOUT game logic. Adding Vaults' mean logic
  of about 19,400 T gives about 235,500 T, over the 234,752 limit. This adds unlike measurements and is only a warning: 15 frames/s is not assured.
- A byte holds two colours: sprites recolour nearby wall pixels (ink bleed). Doom's 2 px mode has one ink per byte, so v5 starts at 4 px only.
- Doom's best sprite method needs about 7 KB per picture and a new art pipeline.

| step | work | continue only if |
|---|---|---|
| V0 | paper design from M4 (see its two-halves option): RAM and ROM map, compiled-game limits, HUD and text in mode 2 (reuse v2's rules), what the language loses | the 3,072 B buffer fits (and a kernel can use that layout) and Vaults' variables, map and code still fit; every lost limit is listed and accepted |
| V1 | walls only: reference picture + Z80 spike with S1's cast, two walls per byte, back buffer + copy; E0 poses | bit exact, and worst walls + copy leaves at least 60,000 T of 234,752 for billboards, logic, HUD and sound |
| V2 | presentation: straight to screen against back buffer, classified with `fine-check.mjs`, moving camera; under contention in Fuse / ZEsarUX | 0 broken frames apart from split writes and torn frames within the v2 fine contract's limit on TSRun; the contention result is reported |
| V3 | billboards: first v4-style column scaling with colour; pre-scaled cells only if that misses | worst frame with 3 billboards + measured Vaults logic <= 234,752. If only <= 293,440 (12 frames/s), the owner decides |
| V4 | look: Doom's backdrop and wall palettes in a Vaults scene, blind A/B against the best v4 look; ink bleed shown in stills and a walk | the owner says it is clearly better than v4 with L1 to L3 |

Then, and only then: a v5 contract, compiler and Studio support, tests, and a showcase game. That is a large project and is not estimated here.
V0 can start after M4. V1 needs S1. A stop at any step still leaves S1 usable in v4.

## 6. Ranking
After each experiment add one row: id, memory B (ROM / RAM), speed T (mean / worst), look verdict and swim, costs, risk, effort, ADOPT / REJECT / OPEN.
1. Reject anything that fails its limit or changes pictures without being asked to.
2. Three lists: by memory freed, by worst-frame T saved, and by the owner's blind look order.
3. Overall order: (a) items that free the memory another accepted item needs; (b) gains with no cost on another axis; (c) trades, best gain for
   effort and bytes first, each decided by the owner; (d) large projects (v5) listed separately.
4. Re-measure the chosen set TOGETHER: bytes and T do not simply add.

### Predicted order (guesses to be replaced by results; not evidence)
| axis | predicted, best first | confidence |
|---|---|---|
| Memory | M1, M2, M3 | M1 size is measured, how much can be removed is not; low for M2, M3 |
| Speed | S1, S2, S4, S3 | medium for S1 (old-cast costs match Doom's); low for the rest. S5, S6 unranked |
| Look in v4 | L1, L2, L4, L3, L5 | low: only the owner can judge |

v5 would probably be the largest look change and carries the largest cost and risk.

## 7. Order of work
E0 -> M1, M4 (then M3, M2 if bytes are still needed) -> S1 -> L1, L2, L4 -> S2, S4, S3 -> L3, L5 -> V0 to V4 (V0 may run early, beside S1)
-> ranking and combined re-measure. S5 and S6 only if the rows above show a need.

Parallel work: M3, S4 and L4 touch separate files. Cheap agents run sweeps, pictures and tables from written briefs; the S1 port, the V0 map and
the review of any surprising result go to the main session or the largest model. Agent results are re-checked from the files.

## 8. Not ranked here
- No effect on the three axes: save / load, digit glyphs, bot difficulty testing, randomised placement.
- Already measured and rejected: interpolated rays, fixed-step march, 1 px columns. Not retested.
- Not built even in Doom: two inks per byte at 64 rays.
- Straight-line weapon drawing: Vaults has no weapon picture; revisit if a game needs one.
- Real hardware is untested; all results are emulator results.

## 9. Results so far (2026-11-27; each re-run by the main session unless marked)
- **E0 poses** (`arcade/spike/ray-eval/e0/RESULTS.md`): 400 poses per map and column width, cold caches. Worst `ray_render`, walls only:
  4 px 150,510 (16x16) / 179,247 (32x32) / 150,323 (Vaults); 2 px 259,990 / 316,338 / 260,296. That is 16 to 19 % above the cold 16-pose
  worst. At 2 px walls alone exceed the 234,752 T tick on all three. The 32x32 worsts also exceed `m8-runtime-perf.mjs`'s limits (174,350 /
  299,200), which that test does not see. Worst found, not proven worst. The higher-model review of the search is NOT done.
- **E0 look** (`arcade/spike/ray-eval/look/RESULTS.md`): v4 swim 19.45 % (win walk), 16.87 % (lose). Blind spot (agent's report, not re-run):
  screen-fixed 1 or 2 px vertical stripes score 0. So swim is only a "not worse than v4" guard; the blind A/B decides. No billboards in these
  tools yet (needed for L4). The A/B page check in headless Chrome was not re-run.
- **E0 contention** (`contention/report-fuse.txt`; Fuse stage re-run from scratch, same report). Fuse 1.9.1 (the 48K delay pattern on
  `$4000-$7FFF`; an emulator model, not hardware) passes every calibration limit. v4 walls cost 11 to 14 % more on average and 15 to 19 % more
  at worst: 32x32 4 px 179,247 -> 213,606 T (21,146 T left in the tick). Mean extra on m32 4 px: 18,942 T stock; 1,739 with only screen writes
  contended; 16,475 with only `RAY_RAM` contended. ZEsarUX fails a calibration limit (agent's finding from its source: no data-read delay on
  the TS2068) and is not counted. So ZEsarUX contention figures, Doom's included, may be low.
- **M1** (`arcade/spike/ray-eval/mem/RESULTS.md`): PASS. Free in one piece 639 -> 5,809 B (+5,170; stage 2). The "798 free" of section 4 includes
  159 B of gaps below `$0100`. Six ray suites pass; Vaults view-on screens and state identical. The title loses its five 2D sprites.
  `m14-runtime-mode` does not pass (it checks the removed phase pool): adopting needs an adapted test, a second published v4 and a linker
  choice. No full verify, mutants or other emulators.
- **M4** (`arcade/spike/ray-eval/mem/RAM-AUDIT.md`; source reading plus watches, not re-checked): no contiguous 4 KB in mode 2 without cutting
  the game area to 8 KB (Vaults is 12,316 B). Two 1,536 B halves at `$5800` and `$7800`, with the ray RAM routines moved, fit on paper.
- M3 is not needed now; M2 waits.
- **L1** attribute bands (`l1/`, candidates `hz`, `near`, `ceil`, `fog`): all meet the L1 contract limits (check re-run). Free per frame (T differs
  on 0 of 2,400 poses), ROM +35 B, RAM 0. Swim is worse for all four: 19.67 / 20.61 / 20.16 / 21.09 against 19.45. So under section 2 none
  counts as a look gain unless the owner replaces the swim rule. The table is fixed in the runtime. Owner's blind A/B (2026-11-27, told in
  words): no preference. So REJECT: not a look gain.
- **L2** seams (`l2/`): A (cell, face) ROM +58 B, mean rise about 5,000 to 5,600 T at 4 px, swim 19.52 (misses by 0.07). B (also half cells)
  ROM +123 B, fails the speed limit (check re-run), swim 19.76. By the limits as written: both REJECT unless the owner replaces them.
- L1 and L2 write-ups: there is no RESULTS.md; the evidence is `CONTRACT.md`, `check-output.txt` and `swim-output.txt` in each folder.
- **S3** near billboards (`s3/`; prototype re-run, the first measurement script not): added T for one wraith at tx <= 256: 72.3k (4 px),
  126.0k (2 px); a 32x32 at that range 238.9k / 436.6k (more than a whole tick by itself). Prototype C caps the drawn size (`hgt` 32 or 24, so
  enemies stop growing at about 1.5 or 2 cells): +6 B ROM, 0 RAM, bit exact against its reference. Win run worst `ray_render` 222,788 ->
  189,117 / 177,426; play ticks over budget 6 -> 0 / 0. The lose run barely changes (6 over remain). `BB_TAB` differs on 3 / 9 real frames, so
  a shot could resolve differently. Speed limit PASS; status OPEN (look and gameplay are the owner's call). Measured on v4 WITHOUT the near
  fix: re-measure with it. 8 px grid for near sprites: estimate only, not built.
- **S4** Vaults logic (`s4/`; checks and measurements re-run): `PROC FRAME` play mean 19,300 (win) / 15,331 (lose). No variant lowers a mean
  by 5,000 T. W2, W3 (chaser caps) and M1 (one enemy move per tick) pass on the forced fight's worst tick only (about -7.3k), and all three
  change gameplay (e.g. win run final health 20 -> 100 / 60 / 80). The agent judges W2/W3's pass weak. S1 (the `SHOOT` divide) fails. Status:
  OPEN for M1, low value; the others not recommended. In the forced fight billboard drawing, not logic, dominates (`ray_render` up to 532k).
- **S1** exact cast (`s1/RESULTS.txt`; done with Opus; all checks re-run, same results): **GAIN, ADOPT candidate.** Same pictures as v4's reference
  on the 2,400 E0 renders, 12,144 more Z80 frames and a 1,000,000-frame JS model sweep. `ray_render` on m32 4 px: worst 179,247 -> 151,690,
  mean 135,195 -> 120,628; no pose slower. 2 px m32 worst 316,338 -> 263,011 (still over the tick). Fuse m32 4 px worst 213,606 -> 175,455.
  ROM +138 B, 501 B free on the STOCK build (no M1 needed); 256 B of table RAM and 6 B of variables freed; no undocumented opcodes; IX / IY
  used inside `ray_render` only. Interrupt injection passes; mutants 36 of 37 (the miss argued equivalent, argument not re-checked). v4 suites:
  one expected failure (`m8-runtime` checks v4's reciprocal table layout, which S1 splits). Not done: whole Vaults ticks, billboard timing,
  billboard mutants, production tests adapted. Re-run on any poses the E0 review adds (`s1/perf.mjs --poses FILE.json`).
  S7 (`RAY_RAM` out of contended memory) is worth less with S1 but still large under Fuse (S1 `code-moved` table).
- **Owner decision 2026-11-27 (S1b):** pictures may change by what Doom's reciprocal rule changes (the S1 agent measured 1.38 % of rays on its
  model sweep, 8.6 % of ray distances) if that makes the cast faster. This replaces "same pictures as v4" for that rule only. The speed gain
  over S1 is NOT yet measured; S1's note says its inline decode already recovers most of what Doom's direct lookup would save.
- **E0 review** (`e0-review/REVIEW.md`; Opus; stopped early at the owner's request; not re-run): no flaw found in the harness. Only the three
  2 px lists were re-searched: nothing above the recorded worst total or cast (one draw pose +23 T). Good enough for rough before / after
  figures; for a different cast expect the set's worst to be about 0.1 to 1.3 % low.
- **Owner 2026-11-27: less testing.** Function first; changes that play well are fine. Build in one pass with one check at the end. This
  replaces sections 1, 4 and 6 where they ask for more. Opus's recommended package (estimates marked in the S1 recommendation, not in this
  file): S1, the near-sprite size cap, the DDA loop and multiply routines in uncontended RAM; Doom's reciprocal rule left out. Awaiting the
  owner's go and cap choice. Catch for step 3: `$CD80-$CDFF` is part of `NV_POOL_A` (2D sprites with the view off).

## 10. Built (2026-11-27, branch `ray-speed`): the owner's go
The owner approved the package ("build that package"), cap choice hgt 32. Built in one pass: S1 (without S1b), the S3 cap (prototype C, hgt 32),
the DDA loop and the cast's four multiply routines in uncontended RAM, and the Vaults stand-still rule. For step 3 neither `$CD80-$CDFF` nor a
recopy was needed: the code the cast runs from RAM there is 225 bytes and fits `$C600-$C6FF`, free in both modes of a view game. Fuse, m32 4 px,
walls only: worst 160,928, mean 128,739 (v4 before 213,606 / 154,137). Vaults win run: ticks over budget 13 -> 2 (the scene switch). Figures,
test changes and limits: `ARCADE_RUNTIME_API_V4.md`, "As built: the ray speed package". Not built: S1b, S4, L1, L2, M1, v5.

