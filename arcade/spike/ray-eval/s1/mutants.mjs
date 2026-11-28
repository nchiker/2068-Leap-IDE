"use strict";
// mutants.mjs -- S1 CONTRACT section 3: the mutant batch on the new code (each [name, [[old, new], ...]] on s1/ray.asm, old exactly once)
// and the seeded fault.  Written before the batch was run; none was removed or changed after a run.
const N2 = '    nop\n    nop\n';
export const SEEDED = ['seeded: the y step does not carry into H (JR C,dda_yc -> JR dda_yt)', [['    jr c,dda_yc\ndda_yt:', '    jr dda_yt\ndda_yt:']]];
export const MUTANTS = [
  // the DDA loop
  ['DDA: sdx not tracked on x steps (ADD IY,DE removed)', [['    jr nz,dda_hx\n    add iy,de\n', '    jr nz,dda_hx\n' + N2]]],
  ['DDA: x block continues on carry (JP NC,dda_x -> JP C)', [['    jp nc,dda_x\n', '    jp c,dda_x\n']]],
  ['DDA: y block continues on no carry (JP C,dda_y -> JP NC)', [['    jp c,dda_y                  ; (A = 0 again)', '    jp nc,dda_y                  ; (A = 0 again)']]],
  ['DDA: entry by the other sign (JP M -> JP P)', [['    jp m,dda_x\ndda_y:', '    jp p,dda_x\ndda_y:']]],
  ['DDA: y step subtracts dx (ADD IX,BC -> ADD IX,DE)', [['    add ix,bc\n    jp c,dda_y', '    add ix,de\n    jp c,dda_y']]],
  ['DDA: x step adds -dy (ADD IX,DE -> ADD IX,BC)', [['    add iy,de\n    add ix,de\n', '    add iy,de\n    add ix,bc\n']]],
  ['DDA: x step order swapped (carry from ADD IY)', [['    add iy,de\n    add ix,de\n', '    add ix,de\n    add iy,de\n']]],
  ['DDA: x cell test with AND (HL) (never a hit)', [['    inc l\n    cp (hl)\n', '    inc l\n    and (hl)\n']]],
  ['DDA: the end of the x block skips the y pointer step (JP dda_y -> JP dda_yt)', [['    jp nc,dda_x\n    jp dda_y\n', '    jp nc,dda_x\n    jp dda_yt\n']]],
  ['DDA: page carry on the wrong flag (JR C,dda_yc -> JR NC)', [['    jr c,dda_yc\ndda_yt:', '    jr nc,dda_yc\ndda_yt:']]],
  // the quadrant patch
  ['dda_patch: x negative steps +1 (DEC L -> INC L)', [['    ld (hl),$2D                 ; DEC L', '    ld (hl),$2C                 ; DEC L']]],
  ['dda_patch: y negative carries up (DEC H -> INC H)', [['    ld a,$25                    ; DEC H', '    ld a,$24                    ; DEC H']]],
  // the hit
  ['HITX: perp from IX instead of IY', [['HITX:\n    ld a,(hl)\n    push iy\n', 'HITX:\n    ld a,(hl)\n    push ix\n']]],
  ['HITY: sdy = sdx + diff (SBC -> ADD)', [['    or a\n    sbc hl,de\n    ld c,1\nhit_c:', '    or a\n    add hl,de\n    ld c,1\nhit_c:']]],
  ['HITY: OR A before SBC removed (equivalent? the carry is 0 after the loop\'s OR A)', [['    or a\n    sbc hl,de\n    ld c,1\nhit_c:', '    sbc hl,de\n    ld c,1\nhit_c:']]],
  ['HITY: side reported as x (LD C,1 -> LD C,0)', [['    sbc hl,de\n    ld c,1\nhit_c:', '    sbc hl,de\n    ld c,0\nhit_c:']]],
  // the ray-start glue and the clamp
  ['ray_one: x clamp to $FFxx (LD H,$7F -> LD H,$FF)', [['    ld h,$7F\n.xd:', '    ld h,$FF\n.xd:']]],
  ['ray_one: y clamp removed', [['    bit 7,h\n    jr z,.yd\n    ld h,$7F\n.yd:', '    nop\n    nop\n    nop\n    nop\n    nop\n.yd:']]],
  ['axis .zero: the reference\'s 65535 unclamped', [['.zero:\n    ld de,32767\n    ld hl,32767                 ; (S1: the reference\'s 65535, clamped; this axis never steps)\n    xor a\n    scf\n    ret\n.slow:                          ; |v| = 1..255: e = 4..11\n    ld e,0\n.nl:\n    add hl,hl\n    inc e\n    ld a,h\n    cp 8\n    jr c,.nl\n    ld a,e', '.zero:\n    ld de,32767\n    ld hl,65535\n    xor a\n    scf\n    ret\n.slow:                          ; |v| = 1..255: e = 4..11\n    ld e,0\n.nl:\n    add hl,hl\n    inc e\n    ld a,h\n    cp 8\n    jr c,.nl\n    ld a,e']]],
  ['axis .bdone: the clamp removed', [['    bit 7,h                     ; S1: clamp a side distance >= 32768 to $7Fxx\n    jr z,.bc\n    ld h,$7F\n', '    nop\n    nop\n    nop\n    nop\n    nop\n    nop\n']]],
  ['ray_one: -dy computed as -(dy) with the high byte added (SUB H -> ADD A,H)', [['    sbc a,a\n    sub h\n    ld h,a                      ; HL = -dy', '    sbc a,a\n    add a,h\n    ld h,a                      ; HL = -dy']]],
  ['ray_one: the y sign lost from the quadrant (SLA C -> NOP NOP)', [['    sla c                       ; C = 2 when y negative\n    xor a', N2 + '    xor a']]],
  ['ray_one: the x sign stored in the wrong byte', [['    ld (R_T0),a                 ; 1 = x negative (the 8-bit multiply path clobbers A)', '    ld (R_T0+1),a                 ; 1 = x negative (the 8-bit multiply path clobbers A)']]],
  ['ray_one: XOR A before the loop (the sign flag lost)', [['    ld a,0                      ; (keeps the flags)', '    xor a\n    nop                      ; (keeps the flags)']]],
  ['ray_one: IY = sdy instead of sdx', [['    pop bc                      ; BC = -dy\n    pop hl                      ; sdx\n    push hl\n    pop iy', '    pop bc                      ; BC = -dy\n    pop hl                      ; sdx\n    push de\n    pop iy']]],
  // the lookup and the tables
  ['RLOOK2: mask $F0 -> $F8', [['    MACRO RLOOK2\n        ld a,l\n        xor h\n        and $F0\n', '    MACRO RLOOK2\n        ld a,l\n        xor h\n        and $F8\n']]],
  ['RLOOK2: high table page +1 missing (INC H -> NOP)', [['        ld e,(hl)\n        inc h\n        ld d,(hl)\n    ENDM\n; (S1:', '        ld e,(hl)\n        nop\n        ld d,(hl)\n    ENDM\n; (S1:']]],
  ['fast: RLOOKF mask $F0 -> $F8 (re-targeted after RLOOKF duplicated RLOOK2\'s text)', [['    MACRO RLOOKF\n        ld a,l\n        xor h\n        and $F0\n', '    MACRO RLOOKF\n        ld a,l\n        xor h\n        and $F8\n']]],
  ['axis .e1: D not doubled', [['.e1:\n    add hl,hl\n    RLOOK2\n    ex de,hl\n    add hl,hl\n    jr .dh', '.e1:\n    add hl,hl\n    RLOOK2\n    ex de,hl\n    nop\n    jr .dh']]],
  ['axis .slow: e lost (LD D,A -> LD D,0)', [['    ld e,a\n    ld d,a                      ; D = e\n    ELSE', '    ld e,a\n    ld d,0                      ; D = e\n    ELSE']]],
  ['table: the split starts one entry late (RAY_RECL+128 -> +129)', [['    ld de,RAY_RECL+128', '    ld de,RAY_RECL+129']]],
  ['table: n = 383 not built (LD IY,384 -> 383; an entry no ray reads)', [['    ld iy,384', '    ld iy,383']]],
  // the inline e = 0 decode (S1_FAST; added with it, before the batch was run on it)
  ['fast: v = -2048 decoded as e = 0 (CP $10 -> CP $11, the first draft\'s bug)', [['    cp $10                      ; (v = -2048 itself, h = $F8, takes axis)', '    cp $11                      ; (v = -2048 itself, h = $F8, takes axis)']]],
  ['fast: x negative reported positive (LD A,1 -> LD A,0)', [['    ld a,1\n    ld (R_T0),a\n    call RAY_MULXN+2', '    ld a,0\n    ld (R_T0),a\n    call RAY_MULXN+2']]],
  ['fast: y positive with the negative multiplier', [['.yf0:\n    RLOOKF\n    ld c,0\n    call RAY_MULYP+2', '.yf0:\n    RLOOKF\n    ld c,0\n    call RAY_MULYN+2']]],
  ['fast: y positive reported negative (LD C,0 -> LD C,1)', [['.yf0:\n    RLOOKF\n    ld c,0\n', '.yf0:\n    RLOOKF\n    ld c,1\n']]],
  ['fast: |v| of a negative x wrong in the high byte (SUB H -> ADD A,H)', [['    jr nc,.xax\n    xor a\n    sub l\n    ld l,a\n    sbc a,a\n    sub h\n', '    jr nc,.xax\n    xor a\n    sub l\n    ld l,a\n    sbc a,a\n    add a,h\n']]],
];
