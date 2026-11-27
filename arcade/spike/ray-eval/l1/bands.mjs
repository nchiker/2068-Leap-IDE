"use strict";
// bands.mjs -- L1: the candidates of CONTRACT section 2, the patches of the runtime copy, the reference attributes.
export const CANDS = {
  v4: [0x05, 0x05, 0x05, 0x05, 0x05, 0x05, 0x0D, 0x0D, 0x0D, 0x0D, 0x0D, 0x0D],
  hz: [0x05, 0x05, 0x05, 0x05, 0x05, 0x05, 0x05, 0x0D, 0x0D, 0x0D, 0x0D, 0x0D],
  near: [0x05, 0x05, 0x05, 0x05, 0x05, 0x05, 0x0D, 0x0D, 0x0D, 0x0D, 0x4D, 0x4D],
  ceil: [0x0D, 0x0D, 0x0D, 0x0D, 0x05, 0x05, 0x05, 0x0D, 0x0D, 0x0D, 0x0D, 0x0D],
  fog: [0x0D, 0x0D, 0x0D, 0x0D, 0x05, 0x05, 0x05, 0x25, 0x25, 0x25, 0x25, 0x65],
};
export const NEW = ['hz', 'near', 'ceil', 'fog'];
/** CONTRACT section 2: no bright black, no FLASH. */
export function checkAttrs(bands, name) {
  if (bands.length !== 12) throw new Error(`${name}: 12 rows expected`);
  for (const a of bands) if (a & 0x80 || (a & 0x40 && (!(a & 7) || !(a & 0x38)))) throw new Error(`${name}: attribute $${a.toString(16)} has FLASH or a bright black`);
}
for (const [k, v] of Object.entries(CANDS)) checkAttrs(v, k);
/** 768 reference attributes: the window's rows from the table, 0 elsewhere (only the window is read). */
export function bandAttrs(bands) {
  const a = new Uint8Array(768);
  for (let cy = 0; cy < 12; cy++) a.fill(bands[cy], (6 + cy) * 32 + 8, (6 + cy) * 32 + 24);
  return a;
}

const OLD_ATTRS = `ray_attrs:
    ld hl,DATTR0+VIEW_CY*32+VIEW_CX
    call .file
    ld hl,DATTR1+VIEW_CY*32+VIEW_CX
.file:
    ld a,(ix+3)
    call .half
    ld a,(ix+4)
.half:
    ld c,6
.row:
    ld b,16
.col:
    ld (hl),a
    inc hl
    djnz .col
    ld de,16
    add hl,de
    dec c
    jr nz,.row
    ret
`;
const NEW_ATTRS = `ray_attrs:
    xor a
    call vm_attr_view
    ld a,1
    jp vm_attr_view
`;
const OLD_VIEW = `vm_attr_view:
    ld hl,(GAME_VIEWDESC)
    inc hl
    inc hl
    inc hl
    ld d,(hl)                   ; D = attr_top
    inc hl
    ld e,(hl)                   ; E = attr_bottom
vm_attr_file:
`;
const newView = (bands, rows) => `vm_attr_view:                   ; L1: one attribute per cell row from BAND_TAB; A = display file.  Clobbers AF, BC, DE, HL.
    ld hl,DATTR0+VIEW_CY*32+VIEW_CX
    or a
    jr z,.file
    ld h,(DATTR1+VIEW_CY*32+VIEW_CX)>>8
.file:
    ld de,BAND_TAB
    ld b,${rows}
.row:
    ld a,(de)
    inc de
    REPT 16
    ld (hl),a
    inc l
    ENDR
    ld a,l
    add a,32-16
    ld l,a
    jr nc,.nc
    inc h
.nc:
    djnz .row
    ret
BAND_TAB:
    DB ${bands.join(',')}
vm_attr_file:
`;
/** The patches of one candidate; fault: 'rows' = the writer leaves the last row out, 'byte' = one wrong table byte (row 8: ink 4). */
export function l1Patches(name, fault = null) {
  const bands = CANDS[name].slice();
  if (fault === 'byte') bands[8] ^= 1;
  return [['ray.asm', OLD_ATTRS, NEW_ATTRS], ['mode.asm', OLD_VIEW, newView(bands, fault === 'rows' ? 11 : 12)]];
}
