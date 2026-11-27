# M4: RAM audit of Leap Arcade runtime v4 (`$4000-$FFFF`)

2026-11-27, branch `ray-mem`. No production file changed. Emulator only (TSRun); real hardware and memory contention are untested.

## 0. How to read the evidence

* **Source** = read from the sources (`file:line`, relative to `arcade/runtime/v4/`).
* **Watch** = `node arcade/spike/ray-eval/mem/ram-watch.mjs` (full output: `ram-watch.txt`): every CPU read and write of the compiled
  Vaults from the cartridge's `ENTRY`, over three runs: win (1,436 ticks, 16 with the view off), lose (392, 31 off), idle (600, 330 off:
  title and demo take turns). Phases: boot, ray ticks (`V_RAY` = 1), view-off ticks. Video fetches are not CPU accesses and are not in it.
* **A watch proves only what those runs did.** "Not accessed" inside a live table or a game-sized area does not make it free. Below, a
  region is called **free** only when the source says nothing uses it in that mode; the watch then confirms or does not.
* One game (Vaults, the only `VIEW3D` example), 4 px columns, a 32 x 32 map, no banked asset.

Lifetime words: **boot** = written or used only before the first tick; **table** = built at boot, read later, must survive;
**tick** = scratch rebuilt and consumed within a tick; **state** = carried from tick to tick; **ray** / **off** = only in ray mode /
only with the view off (`SCENE ... NOVIEW`, or a game without a valid view); **both**; **free**.

## 1. `$4000-$7FFF` (RAM chunks 2 and 3; hidden while a bank is mapped)

The ISR never touches this range. While the bank window is mapped (`tileops.asm` `bank_on`; `docs/ARCADE_BANKING_CONTRACT.md` section 2)
CPU reads see the cartridge.

| range | bytes | owner | lifetime | evidence: source | watch |
|---|---|---|---|---|---|
| `$4000-$57FF` | 6,144 | display file 1 bitmap | both, shown on alternate ticks | `layout.inc:61`; `video.asm:55`, `video.asm:173-235`; `ray.asm:1393-1424`; `sprite.asm` | R W in all phases |
| `$5800-$5AFF` | 768 | display file 1 attributes | both | `layout.inc:62`; `video.asm:59`, `video.asm:185-189`; `ray.asm:505-525`; `mode.asm:185-218` | written in all phases, never read after boot |
| `$5B00-$5CE1` | 482 | `RAY_RAM`: row chain (341), DDA loop, billboard row tails; self-modified | table + patched each ray; ray | `layout.inc:175`; `ray.asm:193-208`, `ray.asm:808-841`, `ray.asm:1391-1535`; `boot.asm:35-59` | 474 B in ray, 0 off |
| `$5CE2-$5DF5` | 276 | six generated multiply routines (46 B each) | cached per frame; ray | `ray.asm:1032-1113`, `ray.asm:1537-1545`; `raybb.asm:52-63` | 276 B in ray, 0 off |
| `$5DF6-$5FFF` | 522 | nothing | **free (all modes)** | `ray.asm:1545` (`ASSERT RAY_MUL_END <= RAY_RAM_LIMIT`); `docs/ARCADE_BANKING_CONTRACT.md:33`; grep finds no other user | never accessed, boot included |
| `$6000-$77FF` | 6,144 | display file 2 bitmap | both | `layout.inc:63` | as file 1 |
| `$7800-$7AFF` | 768 | display file 2 attributes | both | `layout.inc:64` | as file 1 attributes |
| `$7B00-$7FFF` | 1,280 | nothing | **free (all modes)** | `docs/ARCADE_CARTRIDGE_MAP.md:28`; `docs/ARCADE_BANKING_CONTRACT.md:34`; grep finds no user in v4 or the compiler | never accessed, boot included |

**`POKE`:** a game may write any address. The checker warns for a constant address anywhere in `$4000-$FFFF`
(`src/lang/arcade/arcade-check.js:1295-1309`), so no RAM there is promised to games; a game that uses the "free" tails anyway would break.

## 2. `$8000-$BFFF` (chunks 4 and 5)

16,384 B: the game image in DOCK ROM, mapped for the whole run (`layout.inc:19-23`, `layout.inc:33`). The RAM under it is hidden and
unused. Watch: no RAM access (correct: those CPU addresses read the cartridge). Making either chunk RAM costs half the game area.

## 3. `$C000-$DFFF` (chunk 6)

"NV pool" = the sprite phase pool of a `NOVIEW` scene, built when the view is switched off: `$CD00-$CDFF`, `$D700-$D7FF`,
`$EE00-$FA7F` (`layout.inc:334-343`, `mode.asm:132-141`). Vaults needs 1,196 of its 3,712 B (compiler `usage.noviewPhaseRam`); another
game may use all of it.

| range | bytes | owner in ray mode | other use | ray-mode lifetime | evidence: source | watch (ray / off) |
|---|---|---|---|---|---|---|
| `$C000-$C07F` | 128 | none | `PHASE_OFF` (2D shifts), written at boot **also in ray mode**; must survive for view-off scenes | free in ray ticks, but not reusable while 2D `NOVIEW` exists | `layout.inc:311`; `video.asm:71`; `assets.asm:456-489`; `main.asm:245-253` | none / 6 B read |
| `$C080-$C0BF` | 64 | `RAY_PATM` | pool A (games without a view) | table | `layout.inc:162`; `ray.asm:466-502`, `ray.asm:1196-1215` | 28 B read / none |
| `$C0C0-$C0CF` | 16 | `RAY_BLIST` | pool A | tick | `layout.inc:163`; `raybb.asm:76-89`, `raybb.asm:446-480` | 4 B / none (at most 4 billboards listed at once in these runs) |
| `$C0D0-$C0FF` | 48 | none | pool A | free in a view game | `docs/ARCADE_RUNTIME_API_V4.md:52-54` | never |
| `$C100-$C2FF` | 512 | `RAY_COS` | pool A | table | `layout.inc:164`; `ray.asm:356-371`, `ray.asm:679-690` | all live |
| `$C300-$C6FF` | 1,024 | `RAY_RECIP` | pool A | table | `layout.inc:165`; `ray.asm:372-411`, `ray.asm:866-881`; `raybb.asm:483-493` | partly read: **not free** |
| `$C700-$CCFF` | 1,536 | `RAY_HGT` | pool A | table | `layout.inc:166-167`; `ray.asm:412-423`, `ray.asm:1167-1175`; `raybb.asm:336-345` | partly read: **not free** |
| `$CD00-$CD7F` | 128 | `RAY_HHR`, `RAY_PIR` | pool A, NV pool A | tick | `layout.inc:168-169`; `ray.asm:1157-1175` | 64 B / 44 B |
| `$CD80-$CDFF` | 128 | none | pool A, NV pool A | free in ray ticks | `layout.inc:337` | never in Vaults |
| `$CE00-$D0FF` | 768 | `CELL_TILE` | both | state | `layout.inc:315`; `text.asm:39-61`, `video.asm:173-200` | live |
| `$D100-$D3FF` | 768 | `CELL_ATTR` | both | state | `layout.inc:316` | live |
| `$D400-$D45F` | 96 | `DIRTY0` | both | state | `layout.inc:320`; `text.asm:63-92`, `video.asm:242-317`, `ray.asm:536-552` | live |
| `$D460-$D4DF` | 128 | `SPR_TAB` | both | state | `layout.inc:321`; `api.asm:117-142`, `raybb.asm:107-132`, `raybb.asm:1093-1113` | live |
| `$D4E0-$D4FF` | 32 | none | | **free** | `layout.inc:347-348` | never after boot |
| `$D500-$D55F` | 96 | `DIRTY1` | both (the second display file) | state | `layout.inc:322` | live |
| `$D560-$D5DF` | 128 | none | `SPR_DRAWN` (2D records) | free in ray ticks | `layout.inc:324`; `main.asm:90-96`, `mode.asm:237-248` | none / 62 B |
| `$D5E0-$D5FF` | 32 | none | | **free** | `layout.inc:349-350` | never after boot |
| `$D600-$D67F` | 128 | `TILE_ATTR` | both | table | `layout.inc:325`; `video.asm:90-112`, `text.asm:300-303` | partly read |
| `$D680-$D6FF` | 128 | `AST` asset records | both (different meaning of some fields; rewritten at each view switch) | table | `layout.inc:326`, `layout.inc:371-383`; `assets.asm:355-454`; `ray.asm:92-148`; `mode.asm:93-131` | live |
| `$D700-$D7FF` | 256 | none | pool C, NV pool C | free in ray ticks | `layout.inc:327`, `layout.inc:341` | never in Vaults |
| `$D800-$DFFF` | 2,048 | `GLYPH_TAB` (font and tiles, 8 planes) | both | table | `layout.inc:329`; `video.asm:80-88`, `video.asm:153-165` | partly read: **not free** |

## 4. `$E000-$FFFF` (chunk 7; stack and interrupt state)

| range | bytes | owner in ray mode | other use | ray-mode lifetime | evidence: source | watch (ray / off) |
|---|---|---|---|---|---|---|
| `$E000-$E0AF` | 176 | runtime variables (`AY_SHADOW`, frame loop, text, keys, sound; some are 2D scratch) | both | state | `layout.inc:104-109`, `layout.inc:187-242` | live; some bytes used only by 2D code |
| `$E0B0-$E0F7` | 72 | none | `SK_RECT` + skip scratch (2D); boot initialises it | free in ray ticks | `layout.inc:243`; `boot.asm:139-145`; `skip.asm:43-45` | none / **none** (Vaults has under 6 sprites, so the skip analysis returns early) |
| `$E0F8-$E0FB` | 4 | `V_BORDER`, `V_NMAP`, `V_MAPTAB` | both | state | `layout.inc:427-429` | live |
| `$E0FC-$E0FF` | 4 | none | | **free** | `layout.inc:430` | never after boot |
| `$E100-$E13F` | 64 | `BB_TAB`, read by the game next tick (`SEEN`, `DEPTH`) | `FC` / v3 name `V_CAM` | state | `layout.inc:111-112`; `raybb.asm:730-745` | ray R by the game |
| `$E140-$E1AD` | 110 | pose, view, render state | | state (pose, view) + tick | `layout.inc:113-160` | ray only |
| `$E1AE-$E1BF` | 18 | none | | **free** | `layout.inc:160` | never after boot |
| `$E1C0-$E1FF` | 64 | none | frame cache scratch (2D) | free in ray ticks | `layout.inc:385-401` | none / 18 B |
| `$E200-$E9FF` | 2,048 | `GAME_VARS`: the compiled game's | both | state | `layout.inc:92-93`; `arcade-codegen.js:334-335`, `:2944-2945` | Vaults uses 342 B; the rest belongs to the game's limit, **not free** |
| `$EA00-$EDFF` | 1,024 | `MAP_RAM` (32 x 32) | | state | `layout.inc:177`; `ray.asm:278-353`; `raybb.asm:1050-1090` | ray only; **must survive** view-off scenes |
| `$EE00-$EEFF` | 256 | none | NV pool B | free in ray ticks | `layout.inc:339` | none / used |
| `$EF00-$EFFF` | 256 | `RAY_BREC` | NV pool B | tick | `layout.inc:172`; `raybb.asm:267-448` | 224 B / used |
| `$F000-$F1FF` | 512 | none | NV pool B; pool B | free in ray ticks | `layout.inc:331-340` | none / used |
| `$F200-$F6FF` | 1,280 | `RAY_BCODE`; at most 1,077 B are ever generated, so `$F635-$F6FF` (203) cannot be written in ray mode | NV pool B | tick | `layout.inc:173-174`; `raybb.asm:15-17`, `raybb.asm:596-785`; `docs/ARCADE_RUNTIME_API_V4.md:160-163` | 250 B / 128 B |
| `$F700-$F77F` | 128 | `RAY_DISTL`, `RAY_DISTH` | NV pool B | tick | `layout.inc:170-171`; `ray.asm:1149-1156`, `raybb.asm:603-610` | 64 B / none |
| `$F780-$FA7F` | 768 | none | NV pool B (reachable by a larger art set); pool B | free in ray ticks | `layout.inc:331-340` | **never in any phase** in Vaults |
| `$FA80-$FAFF` | 128 | `T3`: tile operations' arguments and scratch (the game writes `RA_*`) | both | tick | `layout.inc:345-346`, `layout.inc:431-442` | live |
| `$FB00-$FB01` | 2 | stack canary | both | state | `layout.inc:86-88` | read each tick |
| `$FB02-$FEFF` | 1,022 | stack | both | tick | `layout.inc:81`, `layout.inc:85` | deepest 36 B (`$FEDC`); the compiled game's depth depends on its recursion: **not free** |
| `$FF00-$FF2A` | 43 | music state | both, used by the ISR | state | `layout.inc:255-271` | live |
| `$FF2B-$FFDF` | 181 | none | | **free** (above the stack top) | `layout.inc:255-257` | never, boot included |
| `$FFE0-$FFE6` | 7 | hand-off diagnostic record | | boot | `layout.inc:246-253`; `boot.asm:87-101` | boot write only |
| `$FFE7-$FFFF` | 25 | none | | **free** | | never |

Note: boot clears `$E000-$F1FF` (`layout.inc:96`) and `$CE00-$DFFF` (`layout.inc:351-352`, `video.asm:63`), so "never after boot" regions
there are written once at boot.

## 5. How much is really unused in ray mode, in chunks 6 and 7

Counting by source, **if the 2D sprite code and its `NOVIEW` pool were gone** (M1) and mode 2 dropped `DIRTY1`:
`$C000` 128, `$C0D0` 48, `$CD80` 128, `$D4E0` 32, `DIRTY1` 96, `SPR_DRAWN` 128, `$D5E0` 32, `$D700` 256, `SK_RECT` 72, `$E0FC` 4,
`$E1AE-$E1FF` 82, `$EE00` 256, `$F000` 512, `$F635` 203, `$F780` 768, `$FF2B` 181, `$FFE7` 25 = **2,951 B, in pieces; the largest
contiguous piece is 768 B** (`$F780-$FA7F`). Some of the smaller 2D scratch inside `$E000-$E0AF` would add a few tens of bytes (not counted).

So **chunks 6 and 7 cannot hold a 4 KB buffer, nor even a 2 KB block, without moving or removing something that is in use.** With 2D
`NOVIEW` scenes kept, the NV pool regions can still be shared with a buffer that is only live in ray ticks (a `NOVIEW` scene needs no ray
buffer), but not with anything that must survive such a scene (`PHASE_OFF`, tables, map, `RAY_RAM`).

## 6. SCLD mode 2 (bitmap `$4000`, colour `$6000`, one screen, no flipping)

`$FF` = 2 shows `$4000-$57FF` with one colour byte per pixel row at `$6000-$77FF` (`docs/ARCADE_HARDWARE_NOTES.md:25-38`;
`docs/ARCADE_FINE_COLOUR_CONTRACT.md:10-12`). **None of what follows has been run: it is the map that v4's users would leave behind.**

### 6.1 What mode 2 frees, and what it takes
* Both bitmap-sized ranges are on screen: `$4000-$57FF`, `$6000-$77FF`. No page flip, so every draw is visible while it happens.
* `$5800-$5AFF` and `$7800-$7AFF` are not shown. v4 writes both (`video.asm:59-62`, `video.asm:185-189`, `ray.asm:505-525`,
  `mode.asm:185-218`): all of those writes must be replaced (a cell's attribute becomes 8 colour bytes in the `$6000` file, as v2's fine
  mode does). That is runtime ROM, not counted here.
* `DIRTY1` (96 B) and the second half of `SPR_DRAWN` (64 B) lose their purpose.
* With the two chunk tails, **`$7800-$7FFF` is one 2,048-byte block with no other user**, and `$5800-$5FFF` is 2,048 bytes whose only
  other user is `RAY_RAM` with the multiply routines (`$5B00-$5DF5`, 758 B).

### 6.2 Buffer size
A 128 x 96 window in 8 x 1 colour is 16 x 96 = **1,536 B of bitmap and 1,536 B of colour, 3,072 B**. The plan's 4 KB (2 KB + 2 KB) allows
for a kernel whose layout leaves holes (v4's chain steps rows with `INC H`; a screen-like layout of that kind needs more than 1,536 B per
plane). Which size is needed depends on the v5 draw and copy kernels, which do not exist yet.

### 6.3 Can it fit?

| option | blocks | fits | what it takes away |
|---|---|---|---|
| **A. two 2 KB blocks** | `$5800-$5FFF` and `$7800-$7FFF` | yes, 2 x 2,048 | the unshown attribute areas; both chunk tails (522 + 1,280 B, today's only large untouched RAM in `$4000-$7FFF`); **and `RAY_RAM` (758 B) must move to chunk 6 or 7**, where the only piece large enough today is `$F780-$FA7F` (768 B, 10 to spare). That piece is part of the `NOVIEW` pool: it is permanently free only without 2D `NOVIEW` sprites; otherwise the pool shrinks from 3,712 to 2,944 B (a compiler limit change) or `RAY_RAM` is recopied at each view switch. The code could also be split between `$F000-$F1FF` and `$F780`, with the same pool conflict |
| **B. two 1,536 B planes** (only if the kernel can use 16 bytes a row) | `$5800-$5DFF`, `$7800-$7DFF`; row chain + DDA + tails (482) to `$7E00-$7FE1`, multiply routines (276) to `$5E00-$5F13` | on paper, wholly inside chunks 2 and 3 | no chunk 6 / 7 RAM at all; leaves 236 B at `$5F14` and 30 B at `$7FE2`. Needs two separately assembled RAM blocks; **not built** |
| C. one contiguous 4 KB block in chunks 2-3 | none: `$5800-$5FFF` ends at the colour file; `$7800-$7FFF` ends at DOCK ROM | **no** | |
| D. contiguous 4 KB from `$7800` | `$7800-$9FFF` if DOCK chunk 4 is not mapped | yes | the game area halves to 8 KB. Vaults' game is 12,316 B: **it does not fit** |
| E. a contiguous 4 KB block in chunks 6-7 | none (section 5) | **no** | only by taking live structures. `GAME_VARS` is exactly 2,048 B (removes game variables; Vaults needs 342) and `GLYPH_TAB` is 2,048 B (the HUD's glyphs); neither gives 4 KB alone and they are not adjacent |
| F. one 2 KB+ block in chunk 7, with `$7800-$7FFF` as the other | `$F000-$FA7F` (2,688 B) | only if `RAY_BCODE` goes (or moves) and `RAY_DISTL/H` (128) moves; it is indexed by its low byte = ray number, so it needs a new page-aligned place or changed code in `hit_c` and `bb_draw`, and none is identified | v4's billboard code generator needs `RAY_BCODE`, so this assumes new v5 billboards; takes `NOVIEW` pool B. Keeps `RAY_RAM` where it is |

**Answer:** no single contiguous 4 KB block exists without halving the game area. **Two 2 KB blocks do exist** (A), at the price of moving
`RAY_RAM`. If 3,072 B are enough, B avoids chunks 6 and 7 altogether.

### 6.4 Costs and open points common to A, B and D
* **Bank window:** `$4000-$7FFF` vanishes while DOCK chunks 2 and 3 are mapped. The loaders write only chunks 6 and 7 and run in the
  game's frame code, not during a render, so a buffer there is not touched (a new rule to keep and test). ZEsarUX lets a mapped DOCK chunk
  be written (`docs/ARCADE_HARDWARE_NOTES.md` section 11), so a stray write would show only there.
* **Contention:** the whole range is the display RAM area. TSRun models none; ZEsarUX uses a 48K pattern; real hardware is unknown
  (`docs/ARCADE_HARDWARE_NOTES.md:72`). A back buffer there may pay it on both the compose and the copy.
* **View-off scenes in mode 2** would need their own sprite publish buffer (v2's fine mode uses the attribute areas and pool B). It could
  share the ray buffer's space, but not while `RAY_RAM` sits inside that space.
* **Still to settle in V0:** where v5's own new tables and larger code-in-RAM go (S1's cast uses more RAM than v4's DDA). Neither is
  included above.
