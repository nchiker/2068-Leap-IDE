"use strict";
// S4 section 3: the variants of vaults.arc, as text patches (CONTRACT.md).  build(name) gives a variant's source.
import { patch, VAULTS_SRC } from './lib.mjs';

function chasers(src, k) {
  let s = patch(src, 'CONST NEN = 5\n', `CONST NEN = 5\nCONST CHASERS = ${k}\n`);
  s = patch(s, '  DIM ei\n', '  DIM ei\n  DIM nch\n');
  s = patch(s, '    FOR i = 0 TO NEN - 1\n      ex(i) = exs(i)', '    nch = 0\n    FOR i = 0 TO NEN - 1\n      ex(i) = exs(i)');
  s = patch(s, '          IF ax < WAKE AND ay < WAKE THEN ea(i) = 1 ENDIF\n',
    '          IF nch < CHASERS THEN\n            IF ax < WAKE AND ay < WAKE THEN ea(i) = 1 : nch = nch + 1 ENDIF\n          ENDIF\n');
  s = patch(s, '    eh(i) = eh(i) - 1 : ea(i) = 1\n', '    IF ea(i) = 0 THEN nch = nch + 1 ENDIF\n    eh(i) = eh(i) - 1 : ea(i) = 1\n');
  return patch(s, '      eh(i) = 0 : ef(i) = 4\n', '      eh(i) = 0 : ef(i) = 4\n      nch = nch - 1\n');
}
function oneMove(src) {
  let s = patch(src, '  DIM ei\n', '  DIM ei\n  DIM lm0, lm1\n');
  s = patch(s, '    FOR i = 0 TO NEN - 1\n      ex(i) = exs(i)', '    lm0 = 4 : lm1 = 3\n    FOR i = 0 TO NEN - 1\n      ex(i) = exs(i)');
  s = patch(s, `  PROC ENEMIES():
    LOCAL i, ax, ay
    FOR i = BAND(fc, 1) TO NEN - 1 STEP 2
`, `  PROC ENEMIES():
    LOCAL i, ax, ay, h, j, n, mover
    h = BAND(fc, 1)
    IF h THEN j = lm1 ELSE j = lm0 ENDIF
    mover = 0 - 1 : n = 0
    WHILE mover < 0 AND n < 3
      j = j + 2
      IF j >= NEN THEN j = h ENDIF
      IF eh(j) > 0 THEN
        IF ea(j) THEN mover = j ENDIF
      ENDIF
      n = n + 1
    WEND
    IF mover >= 0 THEN
      IF h THEN lm1 = mover ELSE lm0 = mover ENDIF
    ENDIF
    FOR i = h TO NEN - 1 STEP 2
`);
  return patch(s, '          CALL MOVEEN(i)\n', '          IF i = mover THEN CALL MOVEEN(i) ENDIF\n');
}
const SHOOT_OLD = `            tol = 8000 DIV (d + 1)
            IF tol < 3 THEN tol = 3 ENDIF
            IF ABS(c - 64) <= tol AND d < bd THEN
              bd = d : best = i
            ENDIF
`;
const shootNew = (near) => `            IF d < bd THEN
              tol = ABS(c - 64)
              IF tol > ${near} THEN
                IF tol > 8000 DIV (d + 1) THEN tol = 0 - 1 ENDIF
              ENDIF
              IF tol >= 0 THEN bd = d : best = i ENDIF
            ENDIF
`;
export const VARIANTS = {
  orig: { src: VAULTS_SRC, awake: 5 },
  W2: { src: chasers(VAULTS_SRC, 2), awake: 2, cap: 2 },
  W3: { src: chasers(VAULTS_SRC, 3), awake: 3, cap: 3 },
  M1: { src: oneMove(VAULTS_SRC), awake: 5, oneMove: true },
  S1: { src: patch(VAULTS_SRC, SHOOT_OLD, shootNew(3)), awake: 5, identical: true },
};
/** The deliberately wrong S1 of check 5.3: it accepts without dividing up to 30 columns from the middle. */
export const S1_WRONG = patch(VAULTS_SRC, SHOOT_OLD, shootNew(30));
