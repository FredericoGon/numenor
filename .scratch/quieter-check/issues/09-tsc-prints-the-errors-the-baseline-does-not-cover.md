# 09: A failing `tsc` step prints the errors the type baseline does not cover

**What to build:** `tsc` exits non-zero on errors the type baseline (`.numenor-baseline/types.json`) may cover, so Númenor compares its output with the baseline itself (`judgeStep` in `src/core/languages/typescript/index.ts`, with `parseTscOutput` and `uncoveredErrors` in `baselines.ts`). Today a failing `tsc --noEmit` step adds a summary per file and code (`describeUncovered`). Now, instead of the last 100 lines of ticket 02, it prints `tsc`'s own message for every error whose file and code the baseline does not fully cover:

- For each file and code where `uncoveredErrors` finds more errors than the baseline records, print every `tsc` line with that file and code, not just the extra ones: identical violations cannot be told apart, so all of them are printed. An error without a file (`error TS5083: …`) counts under file `""`, as `parseTscOutput` does.
- Each message includes the indented lines that follow it and continue it (`tsc --pretty false` indents them by two spaces), up to the next unindented line.
- Errors in files and codes the baseline covers are not printed.
- Keep a short Númenor explanation before the lines, for example the current `tsc --noEmit: errors the type baseline does not cover:` heading, so the agent knows why these lines are shown.
- If the step fails without any uncovered error (for example `tsc` crashed, could not read its config, or printed nothing `parseTscOutput` recognises), print the last 100 lines as in ticket 02.
- If the check log cannot be written (ticket 03), print the short heading and then `tsc`'s full output, covered errors included, because there is no log to look in.

Add the hook this needs to the `Language` interface (`src/core/languages/language.ts`): a way for `judgeStep` (or a new optional method) to give the lines to print in place of the tool's tail. Java uses the same hook in ticket 10; Python does not need it.

Tool output in tests comes from real runs: `test/fixtures/typescript-tools.json` has a `tsc` `fail` entry; if it lacks a message with continuation lines, or several identical errors in one file, capture them from the real pinned `tsc` (`kit/typescript/versions.json`) on a throwaway project and add them, scrubbed to `<project>`.

**Blocked by:** 02, 03

**Status:** done

- [x] An uncovered error next to a covered one (different file or code): only the uncovered one's lines are printed
- [x] A file with more errors of one code than the baseline records: all of that file's errors with that code are printed
- [x] A message's indented continuation lines are printed with it
- [x] A `tsc` run that fails without any parseable error prints the last 100 lines
- [x] With a log that cannot be written, `tsc`'s full output is printed
- [x] The log still holds `tsc`'s full output
- [x] Tests in `test/check-typescript.test.ts` cover the five cases with captured `tsc` output

## Comments

- Added an optional `printedOutput?: readonly string[]` field to `StepJudgement` (in `src/core/languages/language.ts`) and `FinishedStep` (in `src/core/check-reporter.ts`). When a failing step sets `printedOutput`, the reporter prints `explanations` (the short heading) followed by `printedOutput` instead of the 100-line tool tail when the check log is available, and `explanations` followed by full `stdout`/`stderr` when the check log cannot be written (and in the check log). Java can return the same field from `judgeStep` in ticket 10 (including `printedOutput: []` for Spotless's format step).
