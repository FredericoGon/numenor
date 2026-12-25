# 06: Each baseline step looks for its own stale entries

**What to build:** Today `runCheckSteps` (`src/core/check.ts`) calls `language.staleEntries` once and splits the result over the three baseline steps (`lint baseline has no stale entries`, `format baseline has no stale entries`, `type baseline has no stale entries`). If any tool cannot be run, all three report "could not be measured". Change it so stale entries are looked for one baseline at a time:

- In `src/core/languages/language.ts`, `staleEntries` takes the baseline kind (`lint`, `format` or `types`) and returns the stale entries of that baseline alone, or the error that kept it from being measured. The engine calls it once per baseline step and times each call, so each baseline step has its own time (ticket 01's stopgap of giving the shared time to the first step goes away).
- If a tool cannot be run, only its own baseline step reports `could not be measured`, with its error; the other two are measured as usual.
- **TypeScript** (`src/core/languages/typescript/index.ts`, `baselines.ts`): lint is `pruneLint` (still its own ESLint run here; ticket 07 removes it), format is `staleFormat` (Prettier runs only when the format baseline has entries, as today), types reuse the `tsc` step's run.
- **Python** (`src/core/languages/python/index.ts`, `ratchet.ts`): split `findStale` so each kind measures only its own tool (Ruff lint, Ruff format, basedpyright), still running it whether or not the baseline has entries; ticket 08 makes that conditional. The temporary Ruff config may be written once per Ruff measurement here.
- **Java** (`src/core/languages/java/index.ts`, `baselines.ts`): split `findStaleJava` into format (from the format step's run) and lint (Error Prone from the compile step's run, Checkstyle from the Checkstyle step's run). Java has no type baseline: that step reports `0 stale`, as now.
- **The log** holds every tool run a baseline step starts, under that step: its command and its full output, also when the tool fails. `staleEntries` therefore also returns the runs it made. A baseline step that reuses an earlier step's run, or runs no tool, logs no command.
- `numenor baseline --shrink`, `numenor upgrade` and the baselines `init` records keep measuring as they do today (`shrinkBaselines`, `shrinkTypescriptBaselines`, `shrinkJavaBaselines`, `recordBaselines` and the like stay as they are).

Tests through `main` with replaced ports and replayed output: Python from `test/fixtures/captured/`, Java from `test/fixtures/java/captured/java-tools.json`, TypeScript from `test/fixtures/typescript-tools.json`. The Python fixtures record the commands the check runs; if the recorded commands change, regenerate only the projects you need with a time limit (`timeout 300 npm run fixtures -- legacy`, see `CLAUDE.md`).

**Blocked by:** 01

**Status:** done

- [x] Each of the three baseline steps has its own time on its line
- [x] A tool that cannot be run fails only its own baseline step with `could not be measured`; the other baseline steps pass or fail on their own entries (one test per language)
- [x] Stale entries still fail their baseline step as today, with the same explanation and the `numenor baseline --shrink` hint (user story 16)
- [x] The log holds the command and full output of each tool run a baseline step starts, under that step
- [x] `numenor baseline --shrink`, `upgrade` and `init` run the same commands as before (their existing tests pass unchanged)
- [x] Tests cover, for each language, the exact list of commands the check runs, and the isolated "could not be measured"

## Comments

- When a baseline step cannot be measured, its explanation line is formatted as `<step name>: could not be measured: <error>`, matching the `<step name>: FAILED. ...` pattern of the other check steps.
- For TypeScript's type baseline, if `.numenor-baseline/types.json` has entries and the reused `tsc --noEmit` run could not be started, exited outside `[0, 1, 2]`, or exited non-zero without printing any `TSxxxx` diagnostic, the type baseline step reports `could not be measured` instead of falsely marking every recorded entry as stale.
- Python's captured fixtures in `test/fixtures/captured/` did not need regeneration because Python still runs the same 8 check commands in the same order in this ticket (ticket 08 makes them conditional).
