# Runbook: improving the Leap Arcade ray engine (runtime v4) and its examples, with lessons from the Doom spikes

Status: stage 0 DONE 2026-11-27 (`docs/ARCADE_RAY_BASELINE.md`); stages 1 to 6 not started. Plan written 2026-11-23. Source of the ideas: `/home/charlie.day/Projects/Doom/docs/LEAP_ARCADE_LESSONS.md`
(read its section 5 first: it supersedes parts of sections 1 to 4). Doom paths below are relative to `~/Projects/Doom/`.
Scope: the low and medium items only. The fine-colour ray mode ("v5") is out of scope here; it is a separate project (lessons section 3.8).

Everything the Doom note says about Leap is UNVERIFIED until step 0 has been done. All numbers are TSRun T-states; no real TS2068 was used.

## Rules for the whole runbook

1. **Contract first.** Before each stage write its gates (T limits, pixel-equality, look criteria) in a short contract file and do not change them after measuring.
   The owner may replace a gate explicitly; a miss is reported plainly. Model: `docs/SPIKE_*_CONTRACT.md` in Doom, `docs/ARCADE_RAYCASTER_CONTRACT.md` here.
2. **One stage = one branch and one PR.** Worktree per agent brief, cherry-pick and re-run suites (standing rule). Never merge unless the owner says so.
3. **Test commands, no duplicate runs.** While iterating run only the suites the change reads (`node tools/verify.mjs --changed`, or the one named suite). Run `node tools/verify.mjs --all` ONCE per stage, on the final commit before the PR, and not again unless a later commit changed code. The gates below name only what is NEW in that stage; they do not repeat what `--all` already covers. Do not re-measure a baseline that stage 0 recorded: compare against `docs/ARCADE_RAY_BASELINE.md`. Do not re-run a suite whose inputs did not change (a result doc or art edit needs none). Use `arcade/build/check-local.sh` for the one-line status. One waiter, no self-matching `pgrep -f` loops, no leaked Chromes.
4. **Existing ray tests to reuse:** `arcade/tests/m8-common.mjs` (JS reference), `m8-runtime.mjs`, `m8-runtime-perf.mjs`, `m8-runtime-regs.mjs`, `m8-runtime-mem.mjs`, `m8-mutations.mjs`, `m9-mutations.mjs`, `tests/arcade-m8-vaults*.mjs` (script, bot, perf, harness).
5. **Ray source:** `arcade/runtime/v4/ray.asm` (`ray_cast`, `ray_one` at the DDA, `RAY_HHR` / `RAY_PIR`), `raybb.asm` (billboards), `isr.asm`, `layout.inc`, `api.asm`. Example: `arcade/examples/vaults.arc`, `.md`, `.assets.gen.mjs`. API: `docs/ARCADE_RUNTIME_API_V4.md`.
6. **Doom code is original and the owner may reuse it freely.** It is not Leap's style: take the algorithm and the tests, rewrite to Leap's conventions (Leap saves IX / IY, ray render runs with interrupts on, map is a 32-byte stride at `$EA00`).
7. **Model guide.** Routine work (sweeps, mutant reruns, pictures, result docs, art edits, plumbing) goes to Sonnet or Haiku agents from a written brief.
   Steps marked **[HIGHER MODEL]** need design judgement or independent review; use the largest available model (Opus or better) there, or do them in the main session.
   Reason (Doom lessons 14 and 5.6): a cheap spike declared the exact-cast speed-up impossible, a larger model found it; agent hand-offs were wrong or stale often enough that results must be re-checked from the files.
8. **Showcase rule (owner decision):** every improvement shows up in an example game; Vaults is the ray example. Commit resume notes at each milestone.

## Stage 0: Read and baseline (no code changes)  Sonnet

Goal: replace every UNVERIFIED in the Doom note with a fact about Leap, and record baselines.

- Read `ray.asm` (cast, `rw_column`, patched DDA loops), `raybb.asm` (column sampler: does it start at source column 0?), `isr.asm` (what registers does it save; push depth), `layout.inc` (what lives at `$5B00-$5D94`), `skip.asm`, `docs/ARCADE_RUNTIME_API_V4.md` "As built", `docs/ARCADE_RAYCASTER_CONTRACT.md`, `docs/ARCADE_BILLBOARDS_CONTRACT.md`.
- Record baselines with `m8-runtime-perf.mjs` and `arcade-m8-vaults-perf.mjs`: worst `ray_render` on 16x16 and 32x32, 4 px and 2 px, Vaults worst tick, billboard share of the worst picture (Doom note: 96,861 T), cast cost per ray if it can be isolated (Doom's figure on the old method: about 2.3k T).
- Capture still pictures of Vaults (several poses, near and far sprites, corridor, corner) with the existing screenshot path, for before/after.
- Deliverable: `docs/ARCADE_RAY_BASELINE.md` with the facts and numbers. Open questions that remain are listed there.
- Gate: none; this stage only measures.

## Stage 1 (LOW): Test-harness hardening  Sonnet; **[HIGHER MODEL]** to review the pose search

Adds no look change; it makes every later number trustworthy. Do it before any code change.

1. **Worst-pose search** (Doom lesson 2). Port `spike-h/search-h.mjs`, `model-sweep.mjs`, `sweep-h.mjs` to Leap's maps and perf harness; hill-climb for the worst `ray_render` pose per map. Doom's worst cast pose was a corridor along an axis (27.004, 1.004) angle 86. Result: a pose set (target about 400, as Doom's 430 = 30 hand-placed + 400 random) stored under `arcade/tests/fixtures/`, and a note of how far Vaults' "worst of 16" (128,963 / 154,061 T) is below it.
   Review point **[HIGHER MODEL]**: whether the search really reaches the worst case (Doom's first review found 8 to 14 % hidden by a small set).
2. **Garbage pre-fill** (lesson 10): before each frame fill variables, the per-ray arrays, the billboard work area and all CPU registers with garbage (and the bitmap, already done). Reference: `spike-h/v7/run2.mjs`, `render2.mjs`, `check2.mjs`. Expect to find hidden layout or register assumptions; each is a real bug to fix in its own commit.
3. **Table check** (lesson 11): after boot compare every byte of every runtime table with the reference tables (Doom: `verifyTables` in `run2.mjs`). Leap builds its tables at scene start, so add the compare to `m8-runtime.mjs`.
4. **Extra mutants** (lesson 12): in `m8-mutations.mjs` add mutants for table entries used by few rays and for variable aliasing (the `WBOB`/`LPTR` alias in Doom lesson 13 is the model). A mutant that does not change the image is not counted; a miss is fixed by a new scenario, never by weakening a check. Retire a mutant only with a written reason (5.6).
5. **Interrupt-safety test** (5.2): an interrupt injected before every instruction boundary of the billboard and sprite kernels (`raybb.asm`, `sprite.asm`) and the cast, comparing registers, SP and bitmap with the uninterrupted run. Leap already does this for `ray_render` (49,880 injections); extend it. Reference: `spike-h/v7/irq-p.mjs` (random fuzz) and the exhaustive every-instruction test described in `SPIKE_W_RESULTS.md` section 2.
- Gate: every new check is shown to fail on a seeded bug (once, when it is written); any bug found is fixed or listed with the owner's decision. The final `verify --all` is the stage-wide run.

## Stage 2 (LOW): Exact cast  **[HIGHER MODEL] for the port and its review**

The largest known win (Doom: 1,436 vs 2,667 T per ray, 32x32, same pixels). It is hand-written Z80 timing and register-allocation work; Doom's own cheap-model spike judged it impossible, so do the design in the main session or with the largest model, and use cheap agents only for the sweeps and mutant reruns.

- Read first: Doom `SPIKE_H_RESULTS.md` (A and B), `SPIKE_H_REVIEW.md` sections 3 and 4; code `spike-h/v7/hray.asm` (cast), `hbuild.mjs` (loop copies, tables), `hmodel.mjs` (JS model), `common.mjs` `castFrame` (reference). Key ideas: one 16-bit accumulator `diff = sdx - sdy` with carry choosing the next block (43 T per step), the first step by a per-frame multiplier patched into straight-line code, a 256-byte per-axis sign table, four loop copies chosen per frame, two 256-byte per-angle tables replacing two divisions in setup.
- Contract (write first): same `RAY_HHR` / `RAY_PIR` / `DISTL/H` output as v4 for every ray on the stage 1 pose set, bit for bit, EXCEPT near-axis rays where v4 normalises with an exponent and caps the step at 32,767. Decide per case whether v4 or Doom is correct; the reference `m8-common.mjs` rules. Gate: `ray_render` worst on the stage 1 pose set lower than the stage 0 baseline by an amount fixed before measuring (Doom suggests about half the cast share; v4 may already have part of the gain through its per-frame multiply routines `RAY_MULXN/XP/YN/YP`).
- Memory: Doom needs a 256-byte page per map row; Leap uses a 32-stride map at `$EA00`. Prefer keeping Leap's map and paying a lookup in setup, and measure; do not move the map without a contract change.
- Register discipline: the Doom cast uses IXL / IYL (undocumented). Leap v4 saves IX / IY; check the ISR. A documented version costs about 500 T per frame (Doom 3.7 item 5); decide with the owner.
- Tests, only what is new: the cast compare on the stage 1 pose set (reuse it, do not rebuild it), and a fresh mutant batch on the new cast code (Doom: 55 / 55 caught). The existing `m8-runtime*.mjs`, vaults suites and old mutants run once in the stage's final `verify --all`, not separately.
- Deliverable: `ray.asm` change behind the same `ray_one` interface, `docs/ARCADE_RUNTIME_API_V4.md` update, perf table before / after.
- Showcase: the freed T goes to the look (see stage 3 and 5), not to idle time. Decide with the owner which of: 2 px columns on 32x32 maps (v4 2 px is 220,810 / 267,164 T against the 234,752 T limit for 15 frames/s), more billboards, or a higher frame rate.

## Stage 3 (MEDIUM): Wall look  Sonnet for the experiment; **[HIGHER MODEL]** for the design and the final look decision

The "look" items are cheap in T but need to be judged by eye and by the swim metric.

1. **More backdrop bands** (lesson 7, mono). v4 already has `attr_top` / `attr_bottom` per cell row, free in T. Try a horizon band, a brighter near-floor strip, a different ceiling, up to the 12 rows the window has. Doom candidates (fine colour but the idea transfers): `spike-h/v7/palx.mjs`, `pal-i.mjs`; the rejected ones (red floor merges with brick, floor 16 rows below the horizon looks like a hole, blue floor next to the horizon merges with ceiling) are listed in `SPIKE_I_RESULTS.md`; do not repeat them. Per-distance wall ink needs per-column colour and is fine-colour only; skip.
2. **Wall seams** (lesson 6, mono version). In the cast, compare each ray's (cell, face, half-cell bit) with the previous ray's and draw a 1 px dark column at the change. Reference: `spike-h/v7/tex-k.mjs` and `hray.asm` (seam id in IXL / IYL) and `SPIKE_K_RESULTS.md`; Leap's rejected 100 T per pixel was per-row texel lookup, this is cheaper (Doom: +4,160 T cast and +3,987 T draw per frame).
   Measure swim with `spike-h/v7/walk-k.mjs` (anchored-error metric on a recorded walk) against Leap's fixed 8x2 dither tiles; Doom numbers: wall-relative 6 % vs screen-fixed 21 %.
3. Horizontal mortar lines are SP-walked line lists (28 T per line byte) and need either DI or the interrupt repair in stage 1 item 5; only do them if stage 1's test passes for them.
- Gate: cost within the contract T (one perf run on the stage 1 pose set); swim metric not worse than the dither baseline; owner approves the stills (a person judges the look, a bot cannot).
- Examples: apply to Vaults first; one "before" and one "after" pair for the owner.

## Stage 4 (MEDIUM): Billboards  Sonnet for measurement; **[HIGHER MODEL]** for the near-sprite design and the draw-budget rule

1. **Near-sprite cost** (lesson 3). Log T per sprite at 0.26 to 1 cell for a 16x16 and a 32x32 in a Vaults-style scene. Reference: `spike-h/review/near-sprite.mjs`, `SPIKE_H_REVIEW.md` section 2 (open-field 16x16 104,469 T at 0.26 cell vs 67,968 at 0.9). Leap skips sprites nearer than 1/4 cell, which is the costliest range.
   If it breaks the frame budget: add a minimum distance clamp (1.5 to 2 cells) or the 8 px hybrid grid (`SPIKE_F_RESULTS.md`, threshold T = 3 cells). Gameplay consequence: no sprite nearer than the clamp; the owner decides.
2. **Never drop what can hit you** (5.4). Read the budget code in `raybb.asm` / `skip.asm` and the Vaults script: can an enemy in melee reach be skipped? If yes, adopt Doom's rule: a live enemy within reach is never dropped; when that puts the list over budget every entry shrinks to an equal share. This is a play-feedback bug a bot did not find; test it with a human run, not only the bot (`tests/arcade-m8-vaults-bot.mjs`).
3. **Sprite cost table as a strict upper bound** (5.4): measure the per-class cost on the Z80 for every sprite size class instead of modelling it, and re-measure after any kernel change (Doom: the model read 8.6 k T low). Only needed if Leap's budget uses a table; stage 0 says whether it does.
4. **Sprite art rules** (lesson 5): author on 2 px units, draw the figure from source column 0 with an empty right margin if the sampler starts at column 0 (check `raybb.asm`), thin features at least 2 px. This is an art edit of the Vaults sprites in `vaults.assets.gen.mjs`; Sonnet can do it from the rules, a person judges the result.
- Not in this runbook: pre-scaled cell sprites (lesson 4; about 7 KB per picture, needs an asset pipeline and banking; Leap's own spike hit the ROM limit).
- Gate: Vaults worst picture (billboards up to 96,861 T) stays under the tick budget with the new rule (one run of `arcade-m8-vaults-perf.mjs`); no enemy in reach is ever invisible (one human run; the bot run is already in `verify --all`).

## Stage 5 (MEDIUM, optional): Sound and logic budgets  Sonnet; **[HIGHER MODEL]** to review the budget numbers

Only if stage 0 shows a problem; skip otherwise.

- AY events as one byte of bits, caps per tick, latency measured in game scenarios (5.3; `spike-h/sound/`, `SPIKE_S_RESULTS.md`, `SPIKE_T_RESULTS.md`): only if Leap's sound tick has no cost cap. Formats are Leap-compatible. Gate in Doom: tick at most 2,000 T, event latency at most 3 ticks.
- Vaults logic mean is 18,994 T per tick. Profile it by subsystem and cap the simultaneous chasers (lesson 16; Doom's cheap wins were a sort fast path and ticking entities by number parity, ticks capped at 6). Doom reached 16,370 T worst fight frame; rejected on measurement: column culling, AI quota 1, distance-dependent tick, skip-unmoved.
- Level size is a frame-time lever: about 37 T per grid cell crossed by the 32 rays (5.4). Keep Vaults' rooms about 19 cells across or less unless measured.

## Stage 6: Examples and showcase  Sonnet; owner plays

- Vaults gets every accepted improvement of stages 2 to 4 (showcase rule). Update `vaults.md`, the Arcade page clip and stills (the pages `arcade.html` / `leap-ide.html` use `docs/img/arcade/`).
- If stage 2 freed enough T, evaluate a second ray example that uses 2 px columns or more enemies; the owner picks the pitch and it needs a point (clear goal, live controls, rising challenge: owner rule).
- Owner plays in TSRun (give the port 8081 link, not a Fuse command). Real hardware is not requested.

## Do not do here

- Fine-colour ray mode (SCLD mode 2, back buffer, IM 2 pacing): separate project, lessons section 3.8 step 2 and 5.2.
- Interpolated rays, fixed-step ray march, 1 px columns: measured and rejected (lesson 15).
- A 64-ray two-ink draw: not built even in Doom.
- Changing a gate after seeing the numbers.

## Order and dependencies

0 -> 1 -> 2 -> (3, 4 in parallel worktrees) -> 5 (optional) -> 6. Stage 1 must precede 2 (the pose set and the stronger checks judge the cast port). Stage 3 and 4 touch different files (`ray.asm` draw vs `raybb.asm`) but both change the worst frame. Measure each alone against its own gate only; measure the combination ONCE, after both are merged (lesson 13: kG plus the weapon was only 188 T under the limit although each alone was GO). Stage 5 and 6 add no new perf run unless they changed code.

## What to bring from Doom (checklist)

| item | Doom path | use |
|---|---|---|
| Exact cast | `spike-h/v7/hray.asm`, `hbuild.mjs`, `hmodel.mjs`, `common.mjs` | stage 2 |
| Pose search | `spike-h/search-h.mjs`, `model-sweep.mjs`, `sweep-h.mjs` | stage 1 |
| Garbage fill, table check | `spike-h/v7/run2.mjs`, `check2.mjs`, `render2.mjs` | stage 1 |
| Mutation pattern | `spike-h/v7/mutate-*.mjs` | stages 1 and 2 |
| Interrupt tests | `spike-h/v7/irq-p.mjs`, `SPIKE_W_RESULTS.md` section 2 | stage 1 |
| Seams, swim metric | `spike-h/v7/tex-k.mjs`, `walk-k.mjs`, `SPIKE_K_RESULTS.md` | stage 3 |
| Backdrop candidates | `spike-h/v7/palx.mjs`, `pal-i.mjs`, `SPIKE_I_RESULTS.md` | stage 3 |
| Near sprites | `spike-h/review/near-sprite.mjs`, `SPIKE_H_REVIEW.md` | stage 4 |
| Cost table, reach rule | `SPIKE_U2_RESULTS.md`, `STATUS.md` (spike X) | stage 4 |
| AY events | `spike-h/sound/`, `SPIKE_S/T_RESULTS.md` | stage 5 |
| Build speed-ups | `docs/BUILD_SPEEDUPS.md` | all stages |
| Process | `docs/STATUS.md` "How to work", `SPIKE_*_CONTRACT.md` | contracts |
