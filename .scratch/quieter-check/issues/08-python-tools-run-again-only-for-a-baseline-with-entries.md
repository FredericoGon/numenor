# 08: In a Python project, a tool runs again only when its baseline has entries

**What to build:** Today the Python check always runs Ruff lint, Ruff format and basedpyright a second time with the baselines switched off (`LINT_UNBASELINED`, `FORMAT_UNEXCLUDED`, `TYPES_UNBASELINED` in `src/core/languages/python/ratchet.ts`), to look for stale entries. After ticket 06 each runs for its own baseline step. Now each runs only when its own baseline has entries:

- Ruff lint: only when the lint baseline (Ruff `per-file-ignores`, from `readRuffBaselines`) has entries.
- Ruff format: only when the format baseline (Ruff `format.exclude`) has entries.
- basedpyright: only when `.basedpyright/baseline.json` has entries (`readTypeBaseline`).
- A baseline step whose baseline is empty passes with `0 stale` and runs no tool.
- The temporary Ruff config (`UNBASELINED_CONFIG`, written by `withoutRuffBaselines`) is written only when one of the two Ruff runs needs it, and always removed.
- `numenor baseline --shrink`, `numenor upgrade` and `init`'s `recordBaselines` keep measuring as they do today.

The change goes in `src/core/languages/python/ratchet.ts` and `index.ts`. Tests replay captured output from `test/fixtures/captured/` (projects in `test/fixtures/projects/`; `clean` records no type baseline and `legacy` does: check which baselines each adopted fixture has before choosing the ones for each test). The capture records the commands the check runs, so regenerate the projects whose recorded commands change, one or a few at a time and under a time limit, for example `timeout 300 npm run fixtures -- clean`, retrying once on a timeout (see `CLAUDE.md`).

**Blocked by:** 06

**Status:** done

- [x] On a project with empty baselines, the check runs each of Ruff lint, Ruff format and basedpyright once (the exact list of commands is asserted)
- [x] On a project with entries in all three baselines, the check runs the three again, as today (the exact list is asserted)
- [x] With entries in only one baseline, only that tool runs again, and the temporary Ruff config is written only when a Ruff run needs it
- [x] The log holds the command and full output of each tool that runs again, under its baseline step, and no command for a baseline step that runs no tool
- [x] Stale entries still fail their baseline step
- [x] `numenor baseline --shrink` and `upgrade` run the same commands as before
- [x] Tests in `test/check.test.ts` cover the above with regenerated captured output

## Comments

- `src/core/languages/python/index.ts` needed no edits: ticket 06 already delegated `staleEntries` directly to `findStale(ports, root, kind)`.
- `test/capture-fixtures.ts` now also records `shrinkSteps` for overlays with removals (`arch.moved-to-adapters`), since `check` on `arch` no longer runs the unbaselined commands that `baseline --shrink` still executes.
- Regenerated `clean`, `broken` (`broken`, `broken.new-code`), and `arch` (`arch` and its five overlays); left `legacy` untouched because all three of its baselines have entries and its recorded check commands did not change.
