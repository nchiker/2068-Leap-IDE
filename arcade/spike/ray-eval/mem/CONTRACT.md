# Ray evaluation, memory experiments M1 and M4: contract

Written and committed before any cut build or watch run. The M1 pass limit is not changed afterwards (the owner may replace it).
Scope: `docs/ARCADE_RAY_EVALUATION_PLAN.md`. No production file changes; everything lives under `arcade/spike/ray-eval/mem/`.

## M1: ray-only runtime without the 2D sprite code

**Pass limit (fixed):** at least **256 bytes of runtime ROM freed** in a build that
1. boots,
2. renders bit-exact to the JavaScript reference `arcade/tests/m8-common.mjs`, and
3. passes the ray-mode checks that can be run against it.

"Freed" = the full v4 build's occupied bytes of DOCK chunks 0-1 minus the cut build's, measured from the two builds'
`runtime.sym` (so alignment padding and the gaps are counted as the assembler laid them out). The sum of removed module
sizes is not the figure.

"Ray-mode checks": `m8-runtime.mjs`, `m8-runtime-api.mjs`, `m8-runtime-regs.mjs`, `m8-runtime-mem.mjs`,
`m8-runtime-perf.mjs`, the v4 ray parts of `m11-runtime-bank.mjs`, and a per-tick screen comparison of the Vaults runs,
full runtime against cut runtime. A check that fails is listed with its cause. A check that fails because it asserts the
removed 2D behaviour (or the full build's code addresses or size) is reported as such and is not counted as a pass. A
ray-mode check that fails for any other reason fails M1. Production test files are not edited: they run from a generated
copy of the tree in which only `arcade/runtime/v4/` differs.

A build that fails any of 1 to 3 does not pass, whatever it frees.

**Reported, not part of the limit:** the bytes of each stage of the cut, what stops working, what Vaults needs, and what
a linker would have to do to choose the build.

## M4: RAM audit

Deliverable `RAM-AUDIT.md`: every region of `$4000-$FFFF` in v4 with owner, size, lifetime and evidence (file:line);
what is free in SCLD mode 2; whether one 4 KB block or two 2 KB blocks can hold a back buffer for a 128 x 96 window.
No pass limit: it is an audit. Rule: "unused" is claimed as **observed** only where a TSRun read and write watch on
Vaults runs shows it, and the report says which claims come from source reading only. A watch proves only what the runs
exercised.
