# 02: A failing step prints the last 100 lines of its output

**What to build:** A failing tool step prints the last 100 lines of its tool's output instead of all of it. The lines are standard output followed by standard error, counted together. If lines were left out, one line before them says how many, for example `(312 earlier lines left out; the check log has them all)`. Númenor's own explanations for the step (what `judgeStep` and the engine write) are printed in full after the tool output and do not count toward the 100. The log still gets everything.

The limit lives in `src/core/failure-detail.ts`, as a new function the check's reporter calls. `baseline`, `init` and `upgrade` also use this module for their own errors (`failureDetail`, `failureSummaryLine`, with `TAIL_LINES = 20`): those keep their current behaviour and length. The short detail in the step's entry under `Failed steps:` is unchanged.

ESLint, Ruff and basedpyright apply their baselines themselves, so their output already leaves out covered violations: they follow this rule as they are. `tsc` and Java's compile and Checkstyle steps get their own rule in tickets 09 and 10; until then they follow this one.

Tests go through `main` with replaced ports, as in ticket 01, with a fake runner that prints a counted number of lines.

**Blocked by:** 01

**Status:** done

**Size:** small

- [x] A failing step whose tool printed 100 lines shows all 100 and no "left out" line
- [x] A failing step whose tool printed 101 lines shows the last 100 and a line saying 1 line was left out
- [x] Standard output comes before standard error, and the 100 lines count both together
- [x] Númenor's explanation lines for the step are printed in full, outside the 100
- [x] The log holds the full output of the step
- [x] `baseline`, `init` and `upgrade` errors are unchanged (their existing tests, such as `test/failure-detail.test.ts`, pass untouched)
- [x] Tests cover 100 lines, 101 lines, and output split between standard output and standard error

## Comments

- The wording of the "left out" line is mine; the spec only asks that it says how many.
- The tests for the 100-line limit are in `test/check-output.test.ts` (the new describe block at its end). The explanation test uses the integrity step's explanations, because Python tool steps write no explanation lines of their own; TypeScript and Java tool steps do, and the same printing path covers them.
- `failureDetail` and `failureSummaryLine` are unchanged; the limit is the new `checkStepOutput`, which only the check reporter calls. The log keeps the full output.
