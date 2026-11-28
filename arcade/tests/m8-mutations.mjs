"use strict";
// m8-mutations.mjs -- mutation test of the runtime v4 suites: copies arcade/ (runtimes, tools, tests) into a scratch directory under arcade/build/, applies
// one deliberate bug at a time to the ray code (ray.asm, raybb.asm, the RST run switches in boot.asm, the ray branches of main / api / text / assets),
// rebuilds and runs the m8 suites in their quick form (M8_QUICK=1); a mutation is KILLED when at least one suite fails.
//   node arcade/tests/m8-mutations.mjs [name-fragment]      (about 10-25 s per mutant)
//   node arcade/tests/m8-mutations.mjs --check              only verifies that every pattern occurs exactly once
//   node arcade/tests/m8-mutations.mjs --shard=0/4          every fourth mutant (run the shards in parallel)
import { cpSync, readFileSync, writeFileSync, symlinkSync, rmSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ARCADE = join(HERE, '..');
const TSRUN = join(ARCADE, '../tsrun');
const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const only = args.find((a) => !a.startsWith('--'));
const shardArg = args.find((a) => a.startsWith('--shard='));
const [shardI, shardN] = shardArg ? shardArg.slice(8).split('/').map(Number) : [0, 1];
const TESTS = ['m8-runtime-api.mjs', 'm8-runtime-mem.mjs', 'm8-runtime.mjs', 'm8-runtime-regs.mjs'];

const E = (file, from, to) => ({ file, from, to });
const RA = 'ray.asm', BB = 'raybb.asm';
const MUTANTS = [
  // ---- boot: ray_check, the map, the tables, the patterns, the attributes ----
  ['check: colw 8 accepted', [E(RA, '    cp 4\n    ret nz                      ; colw 2 or 4', '    cp 4\n    nop                         ; colw 2 or 4')]],
  ['check: map_w 33 accepted', [E(RA, '    cp 32-4+1\n    ret nc                      ; map_w 4..32', '    cp 32-4+2\n    ret nc                      ; map_w 4..32')]],
  ['check: DIV_VIEW alone is enough', [E(RA, 'ray_check:\n    ld a,(GAME_DIV)\n    and DIV_EXT|DIV_VIEW\n    cp DIV_EXT|DIV_VIEW', 'ray_check:\n    ld a,(GAME_DIV)\n    and DIV_VIEW\n    cp DIV_VIEW')]],
  ['map: values above 4 not clamped', [E(RA, '    cp 5\n    jr c,.v\n    ld a,4\n.v:', '    cp 5\n    jr .v\n    ld a,4\n.v:')]],
  ['map: the next row starts map_w + 1 cells on (32 - map_w - 1)', [E(RA, '    ld a,32\n    sub c\n    ld l,a', '    ld a,31\n    sub c\n    ld l,a')]],
  ['map: the ring of column 31 is not forced', [E(RA, '    ld hl,MAP_RAM+31            ; column 31 (falls into the line)\n.line:', '    ret                         ; column 31 (falls into the line)\n.line:')]],
  ['map: a short list leaves the rest 0 (the array is filled with 0)', [E(RA, '    ld bc,32*32-1\n    ld (hl),1', '    ld bc,32*32-1\n    ld (hl),0')]],
  ['tables: RECIP restoring division keeps the remainder (no subtract)', [E(RA, '    ld h,a                      ; remainder -= n\n    ld a,l\n    sub c\n    ld l,a', '    nop                         ; remainder -= n\n    ld a,l\n    nop\n    ld l,a')]],
  ['tables: HGT[0..32] = 47', [E(RA, '    ld (hl),VIEW_HH\n    ldir', '    ld (hl),VIEW_HH-1\n    ldir')]],
  ['tables: inc_div does not decrement q', [E(RA, '.w:\n    bit 7,h\n    jr z,.ok\n    dec de                      ; q -= 1', '.w:\n    bit 7,h\n    jr z,.ok\n    inc de                      ; q -= 1')]],
  ['patterns: colw 2 masks start at $F0', [E(RA, '    ld c,$F0\n    jr z,.m\n    ld c,$C0', '    ld c,$F0\n    jr z,.m\n    ld c,$F0')]],
  ['attrs: the bottom half gets attr_top', [E(RA, '    call .half\n    ld a,(ix+4)', '    call .half\n    ld a,(ix+3)')]],
  // ---- the tick ----
  // (the tick reaches ray_mask_dirty through vm_pre since language batch 7: the mutant returns at its start)
  ['tick: the window\'s dirty bytes are not masked (cells drawn into the window)', [E(RA, 'ray_mask_dirty:\n    ld a,(V_HIDDEN)', 'ray_mask_dirty:\n    ret\n    ld a,(V_HIDDEN)')]],
  ['tick: 11 rows masked', [E(RA, '    ld l,VIEW_CY*4+1\n    ld b,12', '    ld l,VIEW_CY*4+1\n    ld b,11')]],
  ['render: IY not restored', [E(RA, '    pop af\n    ex af,af\'\n    pop iy\n    pop ix\n    ret', '    pop af\n    ex af,af\'\n    pop hl\n    pop ix\n    ret')]],
  // ---- setup ----
  ['setup: plane x = +mulP(sin)', [E(RA, '    call mul_p\n    call neg_hl\n    ld (R_PLX),hl', '    call mul_p\n    nop\n    nop\n    nop\n    ld (R_PLX),hl')]],
  ['setup: no half step for the first ray (x)', [E(RA, '    ld de,(R_STX)\n    sra d\n    rr e\n    add hl,de\n    ld (R_RDX),hl', '    ld de,(R_STX)\n    sra d\n    rr e\n    nop\n    ld (R_RDX),hl')]],
  ['setup: positive multiplier = frac (not 256 - frac)', [E(RA, '    ld a,(R_PX)                 ; multipliers: negative direction = frac, positive = 256 - frac (0 means 256)\n    ld (R_MXN),a\n    neg', '    ld a,(R_PX)                 ; multipliers: negative direction = frac, positive = 256 - frac (0 means 256)\n    ld (R_MXN),a\n    nop\n    nop')]],
  ['setup: stepOf without the N / 2 rounding', [E(RA, '    rra                         ; N / 2 (carry was 0 from ADD HL,HL: |p| < 32768)\n    ld e,a', '    rra                         ; N / 2 (carry was 0 from ADD HL,HL: |p| < 32768)\n    xor a\n    ld e,a')]],
  ['setup: the cast position is not clamped into the array (a viewer on the ring casts out)', [E(RA, '    ld hl,(RV_Y)\n    call clamp_in', '    ld hl,(RV_Y)\n    nop\n    nop\n    nop')]],
  ['setup: the viewer\'s row ignores bit 3 of y (row AND 7)', [E(RA, '    ld a,l\n    and $03\n    add a,MAP_RAM>>8\n    ld d,a\n    ld (R_MAP0),de', '    xor a\n    nop\n    add a,MAP_RAM>>8\n    ld d,a\n    ld (R_MAP0),de')]],
  ['setup: billboard cos without rounding (C >> 4)', [E(RA, 'fx8:\n    ld de,8', 'fx8:\n    ld de,0')]],
  // ---- axis, multiplies, DDA ----
  // RETIRED 2026-11-27: 'EQUIVALENT axis: the clamp at 8191 missing' -- the clamp's code is gone with the difference-DDA cast: no ray component reaches 6144
  // (m8-runtime.mjs checks that over every angle and ray of both widths), so the split reciprocal table and the uncapped normalisation cover every ray.
  ['axis: e = 1 path shifts R twice', [E(RA, '.e1:\n    add hl,hl\n    RLOOK\n    ex de,hl\n    add hl,hl\n    jr .dh', '.e1:\n    add hl,hl\n    RLOOK\n    ex de,hl\n    add hl,hl\n    add hl,hl\n    jr .dh')]],
  // (2026-11-27: was 'axis: RLOOK takes the odd entry (no RES 0,L)' on the interleaved table; the split table's index is the nibble swap)
  ['axis: RLOOK builds a wrong table index (mask $F8 in the nibble swap)', [E(RA, '        and $F0\n        xor h', '        and $F8\n        xor h')]],
  ['axis: v = 0 steps (first distance 0)', [E(RA, '.zero:\n    ld de,32767\n    ld hl,32767', '.zero:\n    ld de,32767\n    ld hl,0')]],
  ['gen_mul: m = 0 of a negative direction reads as 256', [E(RA, '    dec c\n    jr nz,.hd', '    dec c\n    nop\n    nop')]],
  ['axis: the big path computes e = 7 like e = 8 (no halving)', [E(RA, '    jr z,.b0                    ; e = 8: the product itself\n    jr c,.br                    ; e = 7: / 2', '    jr z,.b0                    ; e = 8: the product itself\n    jr c,.b0                    ; e = 7: / 2')]],
  ['axis: the big path does not saturate', [E(RA, '.b0:\n    ld a,b\n    or a\n    jr nz,.sat', '.b0:\n    ld a,b\n    or a\n    nop\n    nop')]],
  ['ray_one: the step delta is not capped at 32,767 (x)', [E(RA, '.xc:\n    bit 7,d                     ; the step delta: min(D, 32767)\n    jr z,.xd', '.xc:\n    bit 7,d                     ; the step delta: min(D, 32767)\n    jr .xd')]],
  ['gen_mul: a zero bit shifts with RR H (the carry of the previous RR L)', [E(RA, '    ld (hl),$3C\n.rl:', '    ld (hl),$1C\n.rl:')]],
  ['gen_mul: never regenerated when only the kind changes', [E(RA, '    ld a,c\n    cp (hl)\n    ret z                       ; unchanged', '    ld a,c\n    cp a\n    ret z                       ; unchanged')]],
  // (the difference DDA: diff = sdx - sdy - 1 makes every tie an x step)
  ['DDA: ties go to x', [E(RA, '    or a\n    sbc hl,de                   ; diff = sdx - sdy', '    scf\n    sbc hl,de                   ; diff = sdx - sdy')]],
  ['DDA: the y step does not carry into H', [E(RA, '    jr c,dda_yc\ndda_yt:', '    jr dda_yt\ndda_yt:')]],
  ['dda_patch: y negative keeps INC H', [E(RA, '    ld (hl),$D6                 ; SUB n\n    ld a,$25                    ; DEC H', '    ld (hl),$D6                 ; SUB n\n    ld a,$24                    ; DEC H')]],
  ['ray_one: the quadrant is never re-patched', [E(RA, '    cp (hl)\n    call nz,dda_patch', '    cp (hl)\n    nop\n    nop\n    nop')]],
  // ---- hit, composer, chain ----
  // (2026-11-27: perp is the side distance before the step, kept in IY; the mutant adds the delta, the side distance after the step)
  ['hit: perp = sd (no - delta) for x hits', [E(RA, 'HITX:\n    ld a,(hl)\n    push iy\n    pop hl\n', 'HITX:\n    ld a,(hl)\n    push iy\n    pop hl\n    add hl,de\n')]],
  ['hit: the pattern ignores the side', [E(RA, '    dec a\n    add a,a\n    add a,c\n    and 7\n    ld c,a                      ; C = the pattern index', '    dec a\n    add a,a\n    nop\n    and 7\n    ld c,a                      ; C = the pattern index')]],
  // EQUIVALENT: defensive: rays stop inside the 32 x 32 array (its ring is never 0) from a cast position in cells 1..30, so perp < 43 cells (11,008),
  // perp >> 3 < 1,376: the clamp at 1,535 never applies.
  ['EQUIVALENT hit: no clamp of the height index', [E(RA, '    cp RAY_HGT_LEN>>8\n    jr c,.in\n    ld hl,RAY_HGT_LEN-1\n.in:\n    ld a,h', '    cp RAY_HGT_LEN>>8\n    jr .in\n    ld hl,RAY_HGT_LEN-1\n.in:\n    ld a,h')]],
  ['compose: 4-ray sort misses one exchange', [E(RA, '    CAS c,e\n    CAS c,d', '    CAS c,e\n    nop')]],
  ['compose: 2-ray columns never swapped', [E(RA, '    ld a,b\n    cp c\n    jr nc,.sorted\n    ld (hl),b', '    ld a,b\n    cp c\n    jr .sorted\n    ld (hl),b')]],
  ['compose: equal thresholds are not merged', [E(RA, '        cp d\n        jr z,1F                 ; the same threshold as the previous key', '        cp d\n        nop\n        nop                     ; the same threshold as the previous key')]],
  ['compose: an odd unit gets RST_EVEN', [E(RA, '        bit 2,d\n        ld (hl),RST_E_OP\n        jr z,1F\n        ld (hl),RST_O_OP', '        bit 2,d\n        ld (hl),RST_E_OP\n        jr 1F\n        ld (hl),RST_O_OP')]],
  ['compose: the odd-row accumulator ignores the key\'s pattern', [E(RA, '        ld a,c\n        xor (hl)\n        ld c,a\n    ENDM', '        ld a,c\n        nop\n        ld c,a\n    ENDM')]],
  ['compose: h = 48 makes a threshold (unit 48 patched)', [E(RA, '        cp VIEW_HH*4\n        jr z,1F                 ; h = 48: no threshold', '        cp VIEW_HH*4+1\n        jr z,1F                 ; h = 48: no threshold')]],
  ['compose: the upper pointer starts at the lower row', [E(RA, '    ld a,e\n    add a,UBL0\n    ld e,a\n    ld a,(R_UBH)', '    ld a,e\n    add a,LBL0\n    ld e,a\n    ld a,(R_UBH)')]],
  ['RST_ODD restores LD (HL),B', [E('boot.asm', '    ld (hl),$71                 ; LD (HL),C', '    ld (hl),$70                 ; LD (HL),C')]],
  ['RST_EVEN does not restore its unit', [E('boot.asm', '    dec hl\n    ld (hl),$70                 ; LD (HL),B: the unit\'s first byte again', '    dec hl\n    nop\n    nop                         ; LD (HL),B: the unit\'s first byte again')]],
  // ---- billboards ----
  // RETIRED 2026-11-27: 'bb: the 1/4-cell cull at 32' -- the code it changed (CP 64 / RET C, "closer than 1/4 cell") is gone: since the near-billboard
  // fix (contract section 3, "Near billboards") no depth of 1 or more is rejected.  Its successors are the "near:" mutants below.
  ['cap: no size cap (near billboards grow to hgt 48 again)', [E(BB, '    cp BB_HGT_MAX+1             ;', '    cp 255                      ;')]],
  ['near: the old 1/4-cell cull is back (depths 1..63 not drawn)', [E(BB, '    call bb_dp                  ; HL = dp\n    call mul_p', '    ld a,h\n    or a\n    jr nz,.nc\n    ld a,l\n    cp 64\n    ret c\n.nc:\n    call mul_p')]],
  ['near: tx = 0 is not rejected (a billboard beside or on the viewer is drawn)', [E(BB, '    ret z                       ; tx = 0: beside the viewer or on it', '    nop                         ; tx = 0: beside the viewer or on it')]],
  ['near: the screen position uses the true depth (no clamp before mulP)', [E(BB, '    call bb_dp                  ; HL = dp\n    call mul_p', '    nop\n    nop\n    nop\n    call mul_p')]],
  ['near: DEPTH() reports the true depth (no clamp for BB_TAB)', [E(BB, '    ld hl,(R_T0+13)\n    call bb_dp\n    ex de,hl', '    ld hl,(R_T0+13)\n    nop\n    nop\n    nop\n    ex de,hl')]],
  ['near: the clamp is to 32', [E(BB, '    ld l,64\n    ret', '    ld l,32\n    ret')]],
  ['near: the clamp ignores the high byte (depth 256 + 0..63 clamped too)', [E(BB, 'bb_dp:\n    ld a,h\n    or a\n    ret nz', 'bb_dp:\n    ld a,h\n    or a\n    nop')]],
  ['near: the wall test uses the projection depth (hidden by any wall within 64)', [E(BB, '    ld a,(iy+BR_TX)\n    ld (R_T0+13),a\n    ld a,(iy+BR_TX+1)\n    ld (R_T0+14),a', '    ld l,(iy+BR_TX)\n    ld h,(iy+BR_TX+1)\n    call bb_dp\n    ld (R_T0+13),hl')]],
  ['near: the record keeps the projection depth (wall test and draw order lose the true depth)', [E(BB, '    ld hl,(R_T0+8)\n    ld (iy+BR_TX),l', '    ld hl,(R_T0+8)\n    call bb_dp\n    ld (iy+BR_TX),l'), E(BB, '    ld de,(R_T0+8)              ; DE = tx', '    ld l,(iy+BR_TX)\n    ld h,(iy+BR_TX+1)\n    ex de,hl                    ; DE = tx')]],
  ['bb: an instance outside the map in x is drawn', [E(BB, '    ld hl,(VD_XMAX)\n    or a\n    sbc hl,de\n    ret c                       ; x outside the map', '    ld hl,(VD_XMAX)\n    or a\n    sbc hl,de\n    nop                         ; x outside the map')]],
  ['bb: ty = T(dy, cs) + T(dx, sn)', [E(BB, '    ld a,b\n    xor c\n    jp m,.y1', '    ld a,b\n    xor c\n    jp p,.y1')]],
  ['bb: the sign of ty ignores s2 (s3 wrong)', [E(BB, '    xor e\n    xor c\n    xor h', '    xor e\n    nop\n    xor h')]],
  ['bb: tx = P1 + P2 when T(dy, sn) <= 0', [E(BB, '    bit 7,c\n    jr nz,.s2', '    bit 7,c\n    nop\n    nop')]],
  ['bb: tx = P1 - P2 when T(dx, cs) <= 0 (not P2 - P1)', [E(BB, '    ex de,hl\n    pop hl\n    or a\n    sbc hl,de                   ; tx = P2 - P1', '    pop de\n    nop\n    or a\n    sbc hl,de                   ; tx = P2 - P1')]],
  // B1's early behind-the-viewer reject (docs/ARCADE_BILLBOARDS_CONTRACT.md section 5): each mutant rejects drawable instances
  // (2026-11-27: the reject is P2 = 0 since the near-billboard fix; this mutant was 'the early reject at P2 <= 127 (tx = 64..127 lost)' on the old P2 <= 63)
  ['bb: the early reject at P2 <= 127 (tx = 1..127 lost)', [E(BB, '    or h\n    ret z                       ; P2 = 0: tx <= 0, not drawn', '    and $80\n    or h\n    ret z                       ; P2 = 0: tx <= 0, not drawn')]],
  ['near: the early reject keeps the old bound P2 <= 63', [E(BB, '    or h\n    ret z                       ; P2 = 0: tx <= 0, not drawn', '    and $C0\n    or h\n    ret z                       ; P2 = 0: tx <= 0, not drawn')]],
  ['near: the early reject takes P2 = 1 too (tx = 1 lost)', [E(BB, '    or h\n    ret z                       ; P2 = 0: tx <= 0, not drawn', '    and $FE\n    or h\n    ret z                       ; P2 = 0: tx <= 0, not drawn')]],
  ['bb: every sign case takes the T(dx, cs) <= 0 path (and its early reject)', [E(BB, '    bit 7,b\n    jr nz,.s1', '    bit 7,b\n    jr .s1')]],
  ['bb: the sign reject when only T(dx, cs) <= 0', [E(BB, '    and c\n    ret m                       ; s1 = s2 = 1', '    or a\n    ret m                       ; s1 = s2 = 1')]],
  ['bb: wpx without the hpx >> 5 term', [E(BB, '    ld c,a\n    srl a\n    srl a\n    add a,c\n    add a,b\n    ld (iy+BR_WPX),a', '    ld c,a\n    srl a\n    srl a\n    ld a,c\n    add a,b\n    ld (iy+BR_WPX),a')]],
  // (the picture and BB_TAB are the same: a column needs |xc - sxc| < wpx / 2 <= 83 with xc in 1..127, so |sxc - 64| < 147; R_BN, RAY_BLIST and the
  // records differ: m8-runtime.mjs 4b checks them since B1)
  ['bb: the screen offset limit 192 is 255 (only the list differs)', [E(BB, '    cp 192\n    ret nc                      ; off >= 192: not drawn', '    cp 255\n    ret nc                      ; off >= 192: not drawn')]],
  ['bb: the BB_TAB column not clamped at 127', [E(BB, '    cp 128\n    jr c,.cset\n    ld a,127', '    cp 128\n    jr .cset\n    ld a,127')]],
  ['bb: the sort is not stable (equal depths swapped)', [E(BB, '    ld a,(bc)\n    sub e', '    ld a,(bc)\n    scf\n    sbc a,e')]],
  ['bb: the sort compares only the depths\' high bytes', [E(BB, '    ld a,(bc)\n    sub e', '    ld a,(bc)\n    cp a')]],
  ['bb: the list is not sorted (each instance appended)', [E(BB, '    jr nc,.at', '    jr .at')]],
  // the power-of-two heights (hpx by shifts)
  ['bb: h = 32 draws hgt rows (no doubling)', [E(BB, '    add a,a                     ; h = 32: 2 hgt (<= 64)', '    nop                         ; h = 32: 2 hgt (<= 64)')]],
  ['bb: h < 16 shifts one step too few', [E(BB, '    bit 4,b\n    jr nz,.hd', '    bit 3,b\n    jr nz,.hd')]],
  ['bb: h = 48 taken as a power of two', [E(BB, '    ld a,b\n    dec a\n    and b\n', '    ld a,b\n    and $07\n    nop\n')]],
  // EQUIVALENT: AST_H is 1..48 (layout.inc; the compiler's and ray_assets' limit), so the loop never meets h = 0, 64 or 128.
  ['EQUIVALENT bb: h = 0 / 64 / 128 not mapped to hpx = 0', [E(BB, '    xor a                       ; (h = 0, 64, 128: 0)', '    nop                         ; (h = 0, 64, 128: 0)')]],
  ['bb: equal depth draws over the wall', [E(BB, '    sbc hl,de\n    jp nc,.next                 ; hidden by the wall (equal: the wall wins)', '    sbc hl,de\n    jp z,.dvis\n    jp nc,.next                 ; hidden by the wall (equal: the wall wins)\n.dvis:')]],
  ['bb: the image bit is read from the mask byte (+ wb missing)', [E(BB, '    ld a,(R_T0+15)              ; mo + wb\n    add a,e', '    ld a,0                      ; mo + wb\n    add a,e')]],
  ['bb: the source bit is u AND 7 (not 7 - u AND 7)', [E(BB, '    and 7\n    xor 7\n    add a,a\n    add a,a\n    add a,a\n    add a,$46', '    and 7\n    nop\n    add a,a\n    add a,a\n    add a,a\n    add a,$46')]],
  ['bb: K not patched (the row restarts one byte right)', [E(BB, '    ld de,BT_F                  ; fraction only\n    ld a,b\n    ld (BT_F_K+1),a', '    ld de,BT_F                  ; fraction only\n    ld a,b\n    nop\n    nop\n    nop')]],
  ['bb: the first row\'s source v0 ignores the rows above the window', [E(BB, '    neg\n    ld c,a                      ; k0 = -top', '    neg\n    ld c,0                      ; k0 = -top')]],
  ['bb: the u accumulator starts at 0 (k0 ignored)', [E(BB, '    call mul8x16c\n    ld h,l\n    ld l,c\n    push hl', '    call mul8x16c\n    ld hl,0\n    nop\n    push hl')]],
  ['bb: BB_TAB depth not written', [E(BB, '    ld (hl),e\n    inc l\n    ld (hl),d\n    inc l\n    ld a,(iy+BR_COL)', '    nop\n    inc l\n    ld (hl),d\n    inc l\n    ld a,(iy+BR_COL)')]],
  ['bb: the RAM tail with the fraction does not add the integer step', [E(RA, '    add ix,de\n    exx\n    add ix,de\n    exx\n    dec b', '    add ix,de\n    exx\n    nop\n    nop\n    exx\n    dec b')]],
  // (2026-11-27: with the size cap the widest billboard is 111 pixels (56 columns at 2 px) instead of 166 (64), so a 1,024-byte buffer now holds the widest
  // code; the mutant's buffer is 768 bytes (the distances must stay page aligned) to keep testing that the row code and the distances after it must not overlap)
  ['layout: the row code buffer 768 bytes with the distances right after it (the widest code overwrites them)', [
    E('layout.inc', 'RAY_BCODE_LEN   EQU $0500', 'RAY_BCODE_LEN   EQU $0300'), E('layout.inc', 'RAY_DISTL       EQU $F700', 'RAY_DISTL       EQU $F500'),
    E('layout.inc', 'RAY_DISTH       EQU $F740', 'RAY_DISTH       EQU $F540'), E(BB, '    ASSERT RAY_BCODE_LEN >= 64*16+16*3+5 && ', '    ASSERT ')]],
  // ---- the routines ----
  // EQUIVALENT: CP 128 instead of CP 129 differs only for a = 128, which the mutant negates: NEG of 128 is 128 (two's complement), the same angle.
  ['EQUIVALENT COSA: a = 128 folds through NEG (the fold uses CP 128)', [E(BB, 'cos_q:\n    cp 129', 'cos_q:\n    cp 128')]],
  ['SINA = C[a + 64]', [E(BB, 'RT_SINA:\n    ld a,l\n    add a,192', 'RT_SINA:\n    ld a,l\n    add a,64')]],
  ['FXMUL: the 32-bit negate misses the carry into the top word', [E(BB, '    or a\n    ret z\n    dec hl                      ; ~(E:H) = -(E:H) - 1', '    or a\n    nop\n    dec hl                      ; ~(E:H) = -(E:H) - 1')]],
  ['WALL: y 32..255 reads the map (no bound)', [E(BB, '    ld a,d\n    cp 32\n    jr nc,.one\n    call map_addr', '    ld a,d\n    cp 128\n    jr nc,.one\n    call map_addr')]],
  ['SETWALL: type 5 accepted', [E(BB, '    ld a,l\n    cp 5\n    ret nc\n    ld c,a                      ; C = type', '    ld a,l\n    cp 6\n    ret nc\n    ld c,a                      ; C = type')]],
  ['SETWALL: a 0 on the ring is written', [E(BB, '    ld a,h                      ; type 0 on the array\'s ring: ignored\n    or a\n    ret z', '    ld a,h                      ; type 0 on the array\'s ring: ignored\n    or a\n    jr .w')]],
  ['SETWALL: x is checked against map_h', [E(BB, '    ld hl,(RA_X)\n    ld a,(VD_MAPW)', '    ld hl,(RA_X)\n    ld a,(VD_MAPH)')]],
  ['VIEW: x is not clamped to the map', [E(BB, '    push de\n    ld de,(VD_XMAX)\n    call clamp_hl', '    push de\n    ld de,$7FFF\n    call clamp_hl')]],
  ['show_ray: the frame is not stored', [E(BB, '    inc l\n    pop de\n    ld (hl),e\n    ret', '    inc l\n    pop de\n    nop\n    ret')]],
  ['HIT: R = 2 h', [E(BB, '    ld a,(hl)\n    add a,a\n    add a,a\n    ld (de),a\n    scf', '    ld a,(hl)\n    add a,a\n    nop\n    ld (de),a\n    scf')]],
  ['HIT: |d| <= Ra + Rb hits (touching squares)', [E(BB, '    call c,neg_hl\n    or a\n    sbc hl,bc\n    ret', '    call c,neg_hl\n    scf\n    sbc hl,bc\n    ret')]],
  // ---- the branches into the ray code ----
  ['main: no ray branch (the v3 tick in ray mode)', [E('main.asm', '    jp nz,ray_tick', '    nop\n    nop\n    nop')]],
  ['api: show_f has no ray branch (positions clamped)', [E('api.asm', '    jr nz,show_w                ; ray mode', '    nop\n    nop                         ; ray mode')]],
  ['assets: ray mode plans the phase pool (no ray_assets)', [E('assets.asm', '    or a\n    jp nz,ray_assets', '    or a\n    nop\n    nop\n    nop')]],
];

const fileOf = (f) => join(ARCADE, 'runtime/v4', f);
if (checkOnly) {
  let bad = 0;
  for (const [name, edits] of MUTANTS) for (const e of edits) {
    const n = readFileSync(fileOf(e.file), 'utf8').split(e.from).length - 1;
    if (n !== 1) { console.log(`  ?? ${name}: pattern found ${n} times in ${e.file}`); bad++; }
  }
  console.log(`${MUTANTS.length} mutants, ${bad} bad patterns`);
  process.exit(bad ? 1 : 0);
}

const tmp = join(ARCADE, 'build', `m8mut-${process.pid}`);
let killed = 0;
const survived = [], broken = [];
/** A fresh scratch tree: arcade/{runtime,tools,tests}, and tsrun and src linked (m8-common.mjs imports src/tools/raycast-ref.js). */
function scratch() {
  const root = join(tmp, 'root');
  rmSync(root, { recursive: true, force: true });
  mkdirSync(join(root, 'arcade'), { recursive: true });
  for (const d of ['runtime', 'tools', 'tests']) cpSync(join(ARCADE, d), join(root, 'arcade', d), { recursive: true });
  mkdirSync(join(root, 'arcade/build/v4'), { recursive: true });
  symlinkSync(TSRUN, join(root, 'tsrun'));
  symlinkSync(join(ARCADE, '../src'), join(root, 'src'));
  return root;
}
try {
  // the unmutated suites must pass in their quick form first, IN A SCRATCH TREE (else every mutant would count as killed).  (Until 2026-11-27 this ran in
  // the real tree; the scratch tree had no src/ after the wall reference moved there on 2026-11-16, so every suite crashed there and every mutant "died".)
  const base = scratch();
  for (const t of TESTS) {
    const r = spawnSync('node', [join(base, 'arcade/tests', t)], { encoding: 'utf8', timeout: 600000, env: { ...process.env, M8_QUICK: '1' } });
    if (r.status !== 0) {
      console.log(`FAIL: the unmutated ${t} fails in its quick form in the scratch tree: no mutation run\n` + ((r.stdout ?? '') + (r.stderr ?? '')).split('\n').filter((l) => /FAIL|Error/.test(l)).join('\n'));
      rmSync(tmp, { recursive: true, force: true });
      process.exit(1);
    }
  }
  for (const [mi, [name, edits]] of MUTANTS.entries()) {
    if (only && !name.includes(only)) continue;
    if (mi % shardN !== shardI) continue;
    const root = scratch();
    let bad = false;
    for (const e of edits) {
      const p = join(root, 'arcade/runtime/v4', e.file);
      const src = readFileSync(p, 'utf8');
      const n = src.split(e.from).length - 1;
      if (n !== 1) { console.log(`  ?? ${name}: pattern found ${n} times in ${e.file}`); bad = true; break; }
      writeFileSync(p, src.replace(e.from, () => e.to));
    }
    if (bad) { broken.push(name); continue; }
    let failedBy = null, buildErr = false;
    for (const t of TESTS) {
      const r = spawnSync('node', [join(root, 'arcade/tests', t)], { encoding: 'utf8', timeout: 600000, env: { ...process.env, M8_QUICK: '1' } });
      const out = (r.stdout ?? '') + (r.stderr ?? '');
      if (/sjasmplus failed/.test(out)) { buildErr = true; console.log(out.split('\n').filter((l) => /error/.test(l)).slice(0, 3).join('\n')); break; }
      if (r.status !== 0 || r.error) { failedBy = t + ': ' + ((out.match(/FAIL  .*/g) ?? [out.split('\n').filter(Boolean).pop()])[0] ?? '').slice(0, 110); break; }
    }
    if (buildErr) { console.log(`  BUILD ERROR  ${name}`); broken.push(name); }
    else if (failedBy) { killed++; console.log(`  killed       ${name}  <- ${failedBy}`); }
    else { survived.push(name); console.log(`  SURVIVED     ${name}`); }
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
const expectedSurvivors = survived.filter((n) => n.includes('EQUIVALENT'));
const real = survived.filter((n) => !n.includes('EQUIVALENT'));
console.log(`\n${real.length === 0 && broken.length === 0 ? 'PASS' : 'FAIL'}: mutation test (${killed} killed, ${real.length} survived, ${expectedSurvivors.length} equivalent mutant${expectedSurvivors.length === 1 ? '' : 's'} survived as expected, ${broken.length} not run)`);
if (real.length) console.log('survivors: ' + real.join('; '));
process.exitCode = real.length || broken.length ? 1 : 0;
