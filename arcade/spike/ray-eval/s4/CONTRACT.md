# S4: Vaults game logic by subsystem, and a cap on chasers (contract, committed before any S4 measurement)

Plan: `docs/ARCADE_RAY_EVALUATION_PLAN.md` section 4 (S4); Doom lesson 16. TSRun, real frame interrupt, no contention. No production file
changes: variants are text patches of `arcade/examples/vaults.arc` applied at run time (copies are written under `s4/build/`, ignored by
git). Compiler and runtime are production. These limits are not changed after the first measurement (the owner may replace them).
Whether the game is still fun is not judged. The invisible melee wraith is not fixed here.

## 1. Profile (unchanged vaults.arc)
Per PROC, exclusive T (interrupt time excluded; a runtime routine counts for the PROC that calls it), by a shadow stack on the PROC entry
addresses in the compile map. Check: the parts of each tick sum to the tick's PROC FRAME total, and that total equals the one of
`tests/arcade-m8-vaults-perf.mjs`. Figures: mean and worst, over the **play** ticks (scene play, st = 1) of the recorded win and lose runs;
other ticks reported apart. A PROC's worst is its own worst (worsts do not add up).

## 2. Forced fight
A text patch FIGHT, applied to the original and to every variant alike: the five wraiths start awake at posts around the player in one
open part of the maze, and `PLAYTICK` first sets hp = 100 and each wraith's health to 3, so the fight does not end. Several arenas and post
layouts; scripts: standing and firing; turning and firing; walking, turning and firing. It is a forced state, not play; its worst is the
worst found, not a proven worst. The FIGHT lines add some T, the same in every build.

## 3. Variants (fixed now)
- **W2, W3: at most 2 / 3 chasers.** A sleeping wraith wakes by proximity only while fewer than K living wraiths are awake (a shot still
  wakes the one it hits, so shots can exceed K). Under FIGHT only the first K start awake.
- **M1: at most one `MOVEEN` a tick.** The mover is the first awake living wraith of this tick's half after that half's previous mover,
  cyclically. Touch, wake, show / hide and the flash timers are unchanged.
- Further cheap logic changes may be added **by an amendment to this file, committed before they are measured**, once the profile shows what
  costs; each must say whether it is meant to leave gameplay identical.

## 4. Pass limit
A variant counts as a speed gain only if PROC FRAME's **worst or mean falls by at least 5,000 T** (forced fight, or the play ticks of the
Vaults runs). Also reported for every variant: the whole tick's 95th, worst play tick and ticks over 234,752 T on the Vaults runs, the whole
tick and `ray_render` in the fight (what is on screen changes too), game code bytes, and variable bytes. The recorded stick scripts were
made for the unchanged game: once a variant's wraiths behave differently, later ticks are not the same situations.

## 5. Checks
1. Every variant compiles with no errors or warnings on production v4 and runs on the real runtime.
2. **Tick by tick equal to the reference interpreter** (variables, arrays, sprite entries, the map array, the pose), with the method of
   `tests/arcade-m8-differential.mjs` (`SEEN` / `DEPTH` fed the runtime's own `BB_TAB`): win and lose scripts, the fight scripts on the
   FIGHT builds, and three seeded random stick runs. The unchanged game is checked the same way.
3. **The check can fail:** a variant's machine run against the unchanged game's interpreter run must differ.
4. W2 / W3: on every tick without a shot hit, the number of living awake wraiths does not rise above K. M1: at most one `MOVEEN` per tick
   (counted on the machine).
5. Every gameplay difference is listed: from the source, and measured (first tick that differs, health over time, outcome of each run,
   wraiths awake and moved per tick).
Time box: half a session.

## Amendment 1 (after the profile, before any variant's speed was measured)
The profile shows `SHOOT` as the largest single part of the worst fight tick (13,261 T; up to five `8000 DIV (d + 1)`). One variant added:
- **S1: `SHOOT` divides only when the result can matter** (meant to leave gameplay identical): nothing is computed for a wraith that is not
  nearer than the best so far; a wraith within 3 columns of the middle is accepted without dividing (the tolerance is never below 3);
  otherwise the same division and test. Check 5.2 applies, and for S1 also: its machine run equals the **unchanged** game's interpreter
  run on every tick (variables of the unchanged game, arrays, sprites, map, pose); check 5.3 for S1 uses a deliberately wrong copy of it.
No other change that keeps gameplay identical looks able to reach 5,000 T: `MOVEPLAYER`, `PICKUPS`, the key reads and the HUD routines are
each small, or rare. This is a judgement from the table, not a measurement.

Note on the commits: commit 9d26910's message says it holds this amendment; it does not (the command that was to append it was refused
and the commit went ahead). Before this amendment was committed, `verify.mjs` (correctness checks only, no speed figures) had been started
once with S1 in it; it was stopped and none of its output was read.
