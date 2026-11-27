# Ray evaluation, memory: M1 and M4 results

2026-11-27, branch `ray-mem`. Contract: `CONTRACT.md` (committed before the work). No production file changed. TSRun only (no contention,
no ZEsarUX / Fuse run, no real hardware). The full verification suite was not run.

## M1: ray-only runtime without the 2D sprite code

**Verdict against the limit: PASS** (stage 2, the candidate: 5,170 B freed; limit 256 B). Adopting it is the owner's decision: **Vaults
as it stands loses the five sprites of its title picture.**

### Build
`m1/runtime/` is a copy of v4 with the cuts under `IF M1_STAGE < n` (marked `M1-CUT`). `m1/make-tree.mjs <stage>` makes a throwaway copy
of the repository (`arcade/build/ray-eval-m1/stage-<n>`) in which only `arcade/runtime/v4` differs, so production tools and tests run
unchanged. **Stage 0 assembles byte-identical to production v4** (`cmp` of `runtime.bin`).

| stage | what is cut | module bytes | `RT_END` | free after `RT_END` | freed |
|---|---|---|---|---|---|
| 0 | nothing | 15,586 | `$3D81` | 639 | 0 |
| 1 | `sprite.asm`, `skip.asm`, and what cannot stay without them: `erase_all`, `draw_all`, `drawn_dirty` | 11,848 | `$2EE7` | 4,377 | **3,738** |
| **2** | + code stage 1 leaves dead: phase pool plan, frame builder and cache, `PHASE_OFF`, 2D asset fields, `SK_RECT` init, the view switch's record conversion and its register save | 10,416 | `$294F` | **5,809** | **5,170** |
| 3 | + the 2D forms of `RT_SHOW` (screen clamp) and `RT_HIT` (boxes) | 10,039 | `$27D6` | 6,186 | 5,547 |

Per module, stage 2: `sprite` -2,540, `assets` -1,308 (1,566 -> 258), `skip` -632, `main` -433 (543 -> 110), `mode` -239 (436 -> 197),
`boot` -13, `video` -5. Stage 3 also: `text` -196, `api` -132, `assets` -49.

**The amount is larger than the 3,172 B of `sprite` + `skip`, not smaller. Alignment cost nothing:** no other module changed size, and
the gaps are the same 159 B in every stage (figures from `byte-report.mjs`).

**A correction to the baseline:** the "798 bytes free" figure is 16,384 minus the module bytes. It includes 159 B of gaps below `$0100`
(3 + 5 + 7 + 144). **The free space in one piece after `RT_END` is 639 B.** A feature measured against 798 may not fit.

### What is reachable in ray mode (stage 0 source)
Evidence is a cross-reference of every symbol, then the watch (`ram-watch.mjs`), then removal (the cut assembles and passes). In the
watch's **ray ticks, no byte of `sprite`, `skip` or `assets` was executed or read as data** in the three Vaults runs.

| routine / table | module | called from | in ray mode (view on) | with the view off / no view |
|---|---|---|---|---|
| `blitp1..5`, `blitr2..4`, with `BLK*`, `blk*`, `run*`, `ENT_TAB`/`ENT*` | sprite | only `main.asm` `draw_all` | no | yes |
| `erase_cells`, `erase_big`, `erase_r*c*`, `erase_b*` | sprite | only `main.asm` `erase_all` | no | yes |
| `BLIT_ROM`, `BLIT_PAIR` (16 B) | sprite | **nothing, in any mode** (dead in production; never read in the watch): an M3 item | no | no |
| `skip_analysis`, `sk_recptr`, `sk_entptr`, `sk_entrect`, `sk_recrect`, `sk_dirty` | skip | `main.asm` `SKIP_CALL` | no | yes (in Vaults it returns early: fewer than 6 sprites) |
| `MASK_TAB` (80 B) | skip | `sk_dirty`, **and `mode.asm` `drawn_dirty`** | **only inside `RT_VIEWMODE`** (switching a view game: it reads the table only for a 2D record that is set) | yes |
| `erase_all`, `draw_all` | main | `SKIP_CALL` | no | yes |
| `plan_pool` body, `pool_alloc`, `pp_*`, `pool_fail`, `build_frame`, `bf_w1..4` | assets | boot (non-ray), `mode.asm` switch off, `fc_miss` | no (the ray boot leaves at `plan_pool`'s first test for `ray_assets`) | yes |
| `fc_miss`, `prot_bit` | assets | only `draw_all` | no | yes |
| `build_assets`, `read_desc` | assets | boot, both modes | boot: **needed** (`ray_assets` and billboards read `AST_H`, `AST_WB`) | yes. `read_desc` also fills `PHASE_OFF` in ray mode, unused there |
| `delta_axis` | assets | `tileops.asm` `RT_COPY` | **needed**: not sprite code, it only lives there | |

**Shared names, checked:** `RT_SHOW`, `RT_SHOWF`, `RT_HIDE` (`api.asm`) and `RT_HIT` (`text.asm`) are shared entry points, none in the
removed files. Each tests `V_RAY` and in ray mode goes to `show_ray` / `ray_hit` in `raybb.asm`; `RT_HIDE` is the same code in both.
Billboards (`ray_bb`, `bb_project`, `bb_draw`, the row tails) are wholly in `raybb.asm` / `ray.asm` and reference nothing in `sprite` or
`skip`. Text, tiles, `redraw_dirty` and boot do not either. **The compiler links to no symbol of the removed code** (it emits calls to
`RT_*` names, all of which still exist), so Vaults compiles against every stage unchanged.

### Checks
Production suites, unmodified, from each stage's tree (`m1/run-checks.mjs <stage>`). Rendering checks compare against the JavaScript
reference `arcade/tests/m8-common.mjs` bit for bit.

| suite | stage 0 | stage 1 | stage 2 | stage 3 |
|---|---|---|---|---|
| `m8-runtime` (boot, walls, billboards, games) | 84/84 | 84/84 | **84/84** | 84/84 |
| `m8-runtime-api` | 13/13 | 13/13 | **13/13** | 12/13: asserts the removed 2D `RT_SHOW` clamp |
| `m8-runtime-mem` | 34/34 | 34/34 | **34/34** | 34/34 |
| `m8-runtime-perf` | 14/14 | 14/14 | **14/14** | 14/14 |
| `m8-runtime-regs` (49,000+ injected interrupts) | 19/19 | 19/19 | **19/19** | 17/19: the removed labels `show_w`, `hit_w` are "not reached" |
| `m11-runtime-bank` | 35/35 | 35/35 | **35/35** | 35/35 |

Also on stage 2: `m15-runtime-music` 21/21, `m10-runtime-sound` 67/67. Render timings in `m8-runtime-perf` are identical to stage 0's;
its only differing lines are the size and the boot time.

**Vaults tick by tick** (`m1/vaults-compare.mjs <stage>`; win 1,436, lose 392, idle 600 ticks; stages 1, 2 and 3 give the same figures):
every view-on screen (6,912 B; 1,420 + 361 + 270 ticks) is identical to production's; the view mode, `GAME_VARS`, `BB_TAB` and the map
are identical on every tick; with the view off, no attribute byte differs and the bitmap differs by at most 72 B, in cell rows 14-18
(the missing sprites: 16/16, 30/31 and 328/330 of the view-off ticks differ). Still: `m1/title-full-vs-stage2.png` (left production,
right cut).

**The view switch.** Stage 2 rewrites `RT_VIEWMODE` (it no longer saves IX, IY or the alternates, because nothing left in it uses them).
`m14-runtime-mode` cannot check that: on stage 2 it stops with an exception at its phase pool check (line 701), before its switch register
and interrupt tests. Stage 0 passes it 57/57. Its earlier checks on stage 2: **the three v4 switching games without sprite instances pass
against the model**; the other five (three view games with sprites, a non-view game, a refused-view game) fail; all five are set up with
sprites and the model draws them (that this is the only cause is inferred, not diffed byte by byte); the "published
addresses" check fails (moved code, `SK_*` gone). The gap is covered by `m1/switch-check.mjs`: stages 2 and 3 pass 8/8 (registers and SP
kept for OFF, ON and OFF before the first tick; an interrupt after every instruction: 191 / 506 / 1,156 points, same RAM; writes only the
mode bytes, the view's dirty bytes and attributes). Control: stage 0 passes it with production's extra writes allowed, and without that
allowance the confinement check reports them. **This is a spike check, not a replacement for an adapted `m14` with mutants.**

**Expected failures, not ray-mode checks:** `m8-runtime-v3compat` on stage 2: 0 of 4 suites (they are 2D tests).

**Not run:** mutation suites, `m19`, the Studio and interpreter tests, ZEsarUX and Fuse.

### What stops working (stage 2)
1. **No 2D sprite is ever drawn:** in a `SCENE ... NOVIEW`, and in any v4 game without a valid view. Text, tiles, maps, sound and the
   view switch still work. `RT_SHOW` and 2D `RT_HIT` still run, so game logic is unchanged, **silently**: nothing reports the missing
   picture.
2. Stage 3 also changes logic with the view off (positions unclamped; `HIT` compares world squares). **Not recommended:** 377 B for a
   silent behaviour change.
3. The compiler still plans and limits a `NOVIEW` phase pool that the cut runtime never builds, so it could refuse art for no reason.

### Vaults' title (`NOVIEW`): it shows the wraith, a key, two gems and a potion with `SHOW` (`arcade/examples/vaults.arc:268-280`)

| option | effect | cost (estimates marked; none built) |
|---|---|---|
| a. Vaults keeps the full runtime | unchanged | **Vaults gains nothing, and any ray improvement that needs the freed bytes cannot be in Vaults** |
| b. drop the five sprites | the right-hand still: lettering, goblet, sparkles and text remain; the title looks emptier and nothing moves but the sparkle | none |
| c. draw them as tiles, animated by tile swaps (as the sparkle already is) | keeps the picture; movement becomes 8-pixel steps or stationary | game area, not runtime (4,068 B free in Vaults). Estimate: well under 500 B |
| d. make the title a view scene with billboards (as the demo is) | a different, 3D title | a layout redesign: the lettering and text overlap the view's rows 6-17; game area |
| e. a small cell-aligned blitter in the ray-only build | sprites on cell positions | new runtime code and tests; gives back part of the gain (size unknown) |

### How a linker would choose the build (not built)
The ray-only runtime is usable when the game has a `VIEW3D` and **no `NOVIEW` scene reaches a `SHOW`** (through its own or game-level
`PROC`s). This is decided before code generation, since `compile()` takes one runtime's symbols and the two builds' `RT_*` addresses
differ. It needs: a second published v4 build, the choice in the compiler and Studio, an error or fallback for a `NOVIEW` `SHOW`, removal
of the `NOVIEW` pool limit for that build, hash baselines for it, and the ray suites run on both builds. If instead the ray-only build
**replaced** v4, option b, c, d or e is needed for Vaults and `NOVIEW` loses sprites in the language. A v5 would be ray-only from the
start and could take the cut without a second v4.

### Ranking row (plan section 6)
| id | memory ROM / RAM | speed | look | costs | risk | effort | status |
|---|---|---|---|---|---|---|---|
| M1 (stage 2) | +5,170 B ROM (tail 639 -> 5,809). RAM: no change by itself; in a build with this cut the 2D-only regions become reusable (`RAM-AUDIT.md` section 5) | ray render unchanged | unchanged in ray mode; Vaults' title loses 5 sprites | no 2D sprites in `NOVIEW`; a second runtime variant | low in ray mode; the rewritten switch needs real tests and mutants before production | M (choice in compiler / Studio, tests, title) | OPEN: owner decides the title |

## M4: RAM audit
Full tables and evidence: `RAM-AUDIT.md`; watch output: `ram-watch.txt`.

* **Free in every mode:** `$7B00-$7FFF` (1,280) and `$5DF6-$5FFF` (522), never accessed in the three runs, boot included, and without a
  user in the source. Smaller: `$FF2B-$FFDF` (181), `$D4E0`, `$D5E0` (32 each), `$FFE7-$FFFF` (25), `$E1AE` (18), `$E0FC` (4). No RAM is
  promised to a game's `POKE`.
* **Chunks 6 and 7:** even without all 2D code, about 2,951 B are unused in ray mode, in pieces of at most 768 B.
* **SCLD mode 2:** `$7800-$7FFF` becomes a clean 2 KB block; `$5800-$5FFF` another once `RAY_RAM` (758 B) moves. So **two 2 KB blocks:
  yes; one contiguous 4 KB block: no**, short of unmapping DOCK chunk 4 (8 KB game area; Vaults' 12,316 B do not fit).
* A 128 x 96 window in 8 x 1 colour needs 3,072 B, not 4,096. With 1,536 B planes, buffer and RAM code both fit in chunks 2 and 3 on paper
  (option B), if a future kernel can use 16 bytes a row.
* None of the mode 2 layouts has been run. Contention on that whole range is unmeasured.

## Reproduce
```
node arcade/tools/build-runtime-v4.mjs
node arcade/spike/ray-eval/mem/ram-watch.mjs > arcade/spike/ray-eval/mem/ram-watch.txt
node arcade/spike/ray-eval/mem/m1/run-checks.mjs 2                      # also 0, 1, 3; extra suite names may follow
node arcade/spike/ray-eval/mem/m1/vaults-compare.mjs 2 [--stills]
node arcade/spike/ray-eval/mem/m1/switch-check.mjs 2                    # after any run-checks for that stage
node arcade/spike/ray-eval/mem/byte-report.mjs arcade/build/v4/runtime.sym arcade/build/ray-eval-m1/stage-2/arcade/build/v4/runtime.sym
```
`run-checks.mjs` rebuilds the stage's tree each time (its earlier logs go with it).
