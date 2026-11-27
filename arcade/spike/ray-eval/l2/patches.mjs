"use strict";
// patches.mjs -- L2: the patches of the runtime copy (variants A and B, and the seeded faults).
// The seam needs no change to the wall draw: it clears the ray's leftmost pixel in the ray's two masked pattern bytes (R_PE[p], R_PO[p])
// before rw_column composes the byte column.
const VARS = ['layout.inc', 'R4_END          EQU V4VARS+$AE', `R_SID           EQU V4VARS+$AE  ; L2: word: the previous ray's seam id
R_HPTR          EQU V4VARS+$B0  ; L2: word: the hit cell's address
R_HQ            EQU V4VARS+$B2  ; L2: word: variant B: low byte $FF when N > DO / 2
R4_END          EQU V4VARS+$B4`];

const OLD_HITS = `HITX:
    ld h,b
    ld l,c
    ld bc,(R_DX)
    or a
    sbc hl,bc                   ; the perpendicular distance
    ld c,0
    jr hit_c
HITY:
    ex de,hl
    ld de,(R_DY)
    or a
    sbc hl,de
    ld c,1
`;
const HITS_A = `HITX:
    ld (R_HPTR),hl
    ld h,b
    ld l,c
    ld bc,(R_DX)
    or a
    sbc hl,bc                   ; the perpendicular distance
    ld c,0
    jr hit_c
HITY:
    ld (R_HPTR),hl
    ex de,hl
    ld de,(R_DY)
    or a
    sbc hl,de
    ld c,1
`;
// (nothing here touches A, the wall type)
const HALF = (delta) => `    ld b,h
    ld c,l                      ; BC = N = the other axis' side distance - the perpendicular distance
    ld hl,(${delta})
    srl h
    rr l                        ; DO >> 1
    or a
    sbc hl,bc                   ; carry: N > DO >> 1
    sbc hl,hl
    ld (R_HQ),hl
    ex de,hl                    ; HL = the perpendicular distance
`;
const HITS_B = `HITX:
    ld (R_HPTR),hl
    ld h,b
    ld l,c
    ld bc,(R_DX)
    or a
    sbc hl,bc                   ; the perpendicular distance
    ex de,hl                    ; DE = it, HL = sdy
    or a
    sbc hl,de
${HALF('R_DY')}    ld c,0
    jr hit_c
HITY:
    ld (R_HPTR),hl
    ex de,hl
    ld de,(R_DY)
    or a
    sbc hl,de                   ; the perpendicular distance (BC = sdx)
    ex de,hl
    ld h,b
    ld l,c
    or a
    sbc hl,de
${HALF('R_DX')}    ld c,1
`;

const OLD_TAIL = `    ld a,(R_PMASK)
    sub e
    add a,R_PO&$FF
    ret nz                      ; p < R - 1: the column is not complete
`;
const ID_A = `    ld hl,(R_HPTR)              ; L2: the id = cell address * 2 + side
    add hl,hl
    ld a,c
    and 1
    or l
    ld l,a
`;
const ID_B = `    ld a,(R_QUAD)               ; L2: the id = cell address * 4 + side * 2 + q;  q = (N > DO >> 1) xor (the other axis is negative)
    bit 0,c                     ; the side
    jr nz,L2_other_x
    rra                         ; an x hit: the other axis is y, bit 1
L2_other_x:
    ld b,a
    ld a,(R_HQ)
    xor b                       ; L2-FLIP
    and 1
    ld b,a
    ld a,c
    and 1
    add a,a
    or b
    ld hl,(R_HPTR)
    add hl,hl
    add hl,hl
    or l
    ld l,a
`;
const SEAM = (id) => `${id}    ld bc,(R_SID)
    ld (R_SID),hl
    or a
    sbc hl,bc
    jr z,L2_no_seam
    ld a,(R_OUT)
    dec a                       ; L2-RAY0
    jr z,L2_no_seam             ; ray 0 never has a seam
    ld a,e                      ; E = the low byte of R_PO + p
    sub R_PO-R_CM
    ld l,a
    ld h,d
    ld a,(hl)                   ; the column mask m of position p
    ld b,a
    srl a
    ld c,a
    ld a,b
    cpl
    or c
    ld c,a                      ; C = every bit but the leftmost one of m
    ld l,e
    ld a,(hl)
    and c
    ld (hl),a                   ; R_PO[p]
    ld a,l
    sub R_PO-R_PE
    ld l,a
    ld a,(hl)
    and c
    ld (hl),a                   ; R_PE[p]
L2_no_seam:
    ASSERT (R_CM>>8) == (R_KEYS>>8) && (R_PO>>8) == (R_KEYS>>8) && R_SID+6 <= V4VARS+$C0
${OLD_TAIL}`;

export const VARIANTS = ['A', 'B'];
export function l2Patches(variant, fault = null) {
  let hits = variant === 'A' ? HITS_A : HITS_B, tail = SEAM(variant === 'A' ? ID_A : ID_B);
  if (fault === 'noflip') tail = tail.replace('    xor b                       ; L2-FLIP\n', '    nop\n');
  if (fault === 'ray0') tail = tail.replace('    jr z,L2_no_seam             ; ray 0 never has a seam\n', '    nop\n    nop\n');
  if (fault && tail === SEAM(variant === 'A' ? ID_A : ID_B)) throw new Error(`fault ${fault} did not change variant ${variant}`);
  return [VARS, ['ray.asm', OLD_HITS, hits], ['ray.asm', OLD_TAIL, tail]];
}
