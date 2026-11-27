; runtime.asm -- Leap Arcade runtime v4, top file (copy of v3 with scroll.asm replaced by ray.asm).  Assembled with sjasmplus by arcade/tools/build-runtime-v4.mjs.
    DEVICE NOSLOT64K
    INCLUDE "stage.inc"        ; M1-CUT: M1_STAGE 0 (= production v4), 1, 2 or 3
    INCLUDE "layout.inc"
    INCLUDE "boot.asm"          ; $0000 header, $0066 NMI, $0100 entry         (DOCK chunk 0)
    INCLUDE "isr.asm"           ; $0038 frame interrupt                          (DOCK chunk 0)
    INCLUDE "video.asm"         ; $0200 display, cell renderer                   (DOCK chunks 0-1)
    INCLUDE "main.asm"          ; frame loop, erase_all, draw_all                (DOCK chunks 0-1)
    INCLUDE "api.asm"           ; v0 RT_* routines                               (DOCK chunks 0-1)
    INCLUDE "text.asm"          ; cell setters, text, tiles, RT_HIT              (DOCK chunks 0-1)
    INCLUDE "sound.asm"         ; RT_PLAY, RT_SILENCE, the interrupt's sound tick (DOCK chunks 0-1)
    INCLUDE "assets.asm"        ; boot: asset records, phase copies, instances   (DOCK chunks 0-1)
    IF M1_STAGE < 1    ; M1-CUT
    INCLUDE "sprite.asm"        ; blitters and the sprite erase                  (DOCK chunks 0-1)
    ENDIF   ; M1-CUT
    INCLUDE "keys.asm"          ; RT_KEYDOWN                                     (DOCK chunks 0-1)
    IF M1_STAGE < 1    ; M1-CUT
    INCLUDE "skip.asm"          ; skip_analysis: instances that need no erase / draw (DOCK chunks 0-1)
    ENDIF   ; M1-CUT
M_FONT_S:
    INCLUDE "font.inc"          ; FONT_GLYPHS: 96 glyphs x 8 bytes (generated from Leap's font)
M_FONT_E:
    INCLUDE "tileops.asm"       ; language batch 1: RT_FILL / FILLC / COPY / LOADMAP / BORDER / RANDOMISE, maps_boot (after the font: no address moves)
    INCLUDE "ray.asm"           ; v4: the raycaster (ray mode), billboards, RT_VIEW / COSA / SINA / FXMUL / WALL / SETWALL
    INCLUDE "mode.asm"          ; language batch 7: RT_VIEWMODE (the view off / on per scene), appended so that no address moves
RT_END:
    ASSERT RT_END <= $4000      ; the runtime fits DOCK chunks 0-1
    INCLUDE "game_placeholder.asm"      ; $8000 game image slot                    (DOCK chunks 4-5)
    SAVEBIN "mem.bin", 0, 65536
