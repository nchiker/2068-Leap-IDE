; harness.asm -- the timing cartridge's game (CONTRACT.md section 2).  Runtime v4 (or a relocated copy) calls frame_entry once; it never
; returns.  Per sample: pose + cold caches, EI / HALT / DI, the phase delay, then MSTART: CALL h_call ... MEND:.  After MEND the checksum,
; with HL = s1 and DE = s2 at MSUM:.  MDONE: when the table ends.  lib.mjs writes data.inc (defines, view descriptor, plan, tables).
    DEVICE NOSLOT64K
    INCLUDE "runtime.inc"
    INCLUDE "defs.inc"          ; F4VAL, SCREEN_MOVED (0/1), NPHASE, NRAYS, FAULT_SAMPLE ($FFFF = none)

CAL_U       EQU $F400           ; uncontended: RAY_BCODE, which a walls-only render never touches
CAL_C       EQU $7B00           ; contended: unused RAM of chunk 3 (RAM-AUDIT.md)
; the harness's own variables: uncontended RAM a walls-only view game never uses ($F000-$F1FF, RAM-AUDIT.md)
phase_i     EQU $F000
row_n       EQU $F001
scr_hi      EQU $F002
sample_no   EQU $F003

    ORG $8000
    DW init_entry
    DW frame_entry
    DB $C1, 0                   ; frame_div 1 | DIV_EXT | DIV_VIEW; no assets
    DW sprtab, 0, 0, 0, inst_table
    DW 0                        ; $8010 map_table
    DW view_desc                ; $8012
sprtab:
inst_table:
    DB 0

init_entry:
    ret

h_call:
    jp (hl)

frame_entry:
    di
    ld a,F4VAL                  ; $33 = as the runtime has it; $13 = chunk 5 ($A000-$BFFF) is home RAM
    out ($F4),a
    call ray_boot               ; map, tables, and the RAM routines copied to this variant's RAY_RAM
    ld hl,0
    ld (sample_no),hl
    ld ix,poses
next_pose:
    ld a,(ix+0)                 ; type: 0 end, 1 ray_render, 2 cal_a, 3 cal_n, 4 cal_c
    or a
    jp z,done
    xor a
    ld (phase_i),a
next_phase:
    ld a,(ix+0)
    cp 1
    jr nz,no_setup
    ld l,(ix+1)
    ld h,(ix+2)
    ld (RV_X),hl
    ld l,(ix+3)
    ld h,(ix+4)
    ld (RV_Y),hl
    ld a,(ix+5)
    ld (RV_A),a
    ld a,(ix+6)                 ; the file (a relocated screen: always 0 in the table)
    ld (V_HIDDEN),a
    or a
    jr z,.f0
    ld a,$20
.f0:
    ld (V_HOFF),a
    ; E0 amendment 1: each wall multiply buffer holds m = (the pose's m) XOR $FF, kind $FF; R_QUAD $FF
    ld a,(ix+1)
    cpl
    ld (RAY_MULXN),a
    ld a,(ix+1)
    neg
    cpl
    ld (RAY_MULXP),a
    ld a,(ix+3)
    cpl
    ld (RAY_MULYN),a
    ld a,(ix+3)
    neg
    cpl
    ld (RAY_MULYP),a
    ld a,$FF
    ld (RAY_MULXN+1),a
    ld (RAY_MULXP+1),a
    ld (RAY_MULYN+1),a
    ld (RAY_MULYP+1),a
    ld (R_QUAD),a
no_setup:
    ld a,(phase_i)
    add a,a
    ld e,a
    ld d,0
    ld hl,phases
    add hl,de
    ld c,(hl)
    inc hl
    ld b,(hl)                   ; BC = the delay loop's count (>= 1)
    ei
    halt                        ; woken by the frame interrupt: the delay starts at a known place in the frame
    di
.delay:
    dec bc
    ld a,b
    or c
    jr nz,.delay
    ld a,(ix+0)
    add a,a
    ld e,a
    ld d,0
    ld hl,targets-2
    add hl,de
    ld e,(hl)
    inc hl
    ld d,(hl)
    ex de,hl
MSTART:
    call h_call
MEND:
    nop
    ld a,(ix+0)
    cp 1
    jr z,do_sum
    ld l,a                      ; a calibration: HL = its type, DE = 0
    ld h,0
    ld de,0
    jp summed
do_sum:
    IF SCREEN_MOVED
    ld a,$A0
    ELSE
    ld a,(V_HOFF)
    or $40
    ENDIF
    ld (scr_hi),a
    ld hl,(sample_no)           ; the fault: one window byte changed after this sample's render
    ld de,FAULT_SAMPLE
    or a
    sbc hl,de
    jr nz,.nofault
    add a,high FAULT_OFF
    ld h,a
    ld l,low FAULT_OFF
    ld a,(hl)
    xor 1
    ld (hl),a
.nofault:
    ld hl,0                     ; s1
    ld de,0                     ; s2
    ld iy,rows
    ld a,96
    ld (row_n),a
.row:
    ld c,(iy+0)
    ld a,(scr_hi)
    add a,(iy+1)
    ld b,a
    inc iy
    inc iy
    DUP 16
    ld a,(bc)
    add a,l
    ld l,a
    adc a,h
    sub l
    ld h,a
    ex de,hl
    add hl,de
    ex de,hl
    inc c
    EDUP
    ld a,(row_n)
    dec a
    ld (row_n),a
    jp nz,.row
    MACRO SUMARR addr
    ld bc,addr
    ld a,NRAYS
    ld (row_n),a
.a:
    ld a,(bc)
    add a,l
    ld l,a
    adc a,h
    sub l
    ld h,a
    ex de,hl
    add hl,de
    ex de,hl
    inc bc
    ld a,(row_n)
    dec a
    ld (row_n),a
    jr nz,.a
    ENDM
    SUMARR RAY_HHR
    SUMARR RAY_PIR
    SUMARR RAY_DISTL
    SUMARR RAY_DISTH
summed:
MSUM:
    nop
    ld bc,(sample_no)
    inc bc
    ld (sample_no),bc
    ld a,(phase_i)
    inc a
    ld (phase_i),a
    cp NPHASE
    jp c,next_phase
    ld de,7
    add ix,de
    jp next_pose
done:
    di
MDONE:
    nop
    jr $

targets:
    DW ray_render, cal_a, cal_n, cal_c

    MACRO CALBODY
    ld c,12
.o:
    ld b,0
.i:
    ld a,(hl)
    ld (hl),a
    inc l
    djnz .i
    dec c
    jr nz,.o
    ret
    ENDM
cal_a:
    ld hl,CAL_U
    CALBODY
cal_n:
    DUP 100
    nop
    EDUP
    ld hl,CAL_U
    CALBODY
cal_c:
    ld hl,CAL_C
    CALBODY


    INCLUDE "data.inc"          ; view_desc, FAULT_OFF, phases, rows, rle, poses
GAME_END:
    ASSERT GAME_END <= $A000    ; everything the harness needs is in chunk 4
    SAVEBIN "game.bin", $8000, GAME_END-$8000
