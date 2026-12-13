# 04: TypeScript baselines and their stale-entry checks

**What to build:** Spec "Baselines", stories 5, 6, 8 and 11; ADR 0010. At `init --typescript` on a project with violations: run `eslint --suppress-all` (writes `eslint-suppressions.json`), list the files Prettier would change in `.prettierignore` between Númenor's markers, record `tsc` errors as error code counts per file in `.numenor-baseline/types.json`, and list existing source files outside the layers as legacy modules. The type step fails only on errors the baseline does not cover. The stale-entry steps fail on stale entries in each of the three baselines, and `baseline --shrink` removes them (`eslint --prune-suppressions` for lint). `baseline --report` lists TypeScript debt.

**Blocked by:** 03

**Status:** done

- [x] On a throwaway project with lint, format and type violations and a file outside the layers, `init` then `check` passes, and no source file changed
- [x] Fixing a baselined violation makes the check fail with a stale entry; `baseline --shrink` makes it pass
- [x] A new violation in a baselined file fails the check
- [x] `baseline --report` lists per-file debt and totals
- [x] Core logic tested with in-memory fakes; commands end to end with replayed tool output

## Comments

- Formats: `.prettierignore` block is delimited by `# >>> numenor baseline …` and `# <<< numenor baseline`; `.numenor-baseline/types.json` is `{"files": {"<file>": {"<TS code>": count}}}`, written only when there are errors.
- The check's `eslint` step now runs with `--pass-on-unpruned-suppressions` so a stale suppression fails only its own step. That step finds stale entries by pruning a temporary copy of `eslint-suppressions.json` (`--suppressions-location`); `baseline --shrink` keeps the pruned copy. ESLint writes the file without a trailing newline, so it is rewritten with one (otherwise `prettier --check` fails on it).
- The tsc step runs `tsc --noEmit --pretty false` and fails only on errors above the baseline's counts; its output is reused for the type stale check.
- The format baseline is measured with a temporary ignore file (the project's `.prettierignore` without the block) passed to `prettier --list-different`.
- Checked the tool calls against real ESLint 10.17, Prettier 3.10 and tsc 6.0 on a throwaway project (record, stale detection, shrink). The full kit ESLint config could not be loaded there because `@eslint-community/eslint-plugin-eslint-comments` is not installed in this sandbox, so that run used typescript-eslint's strict config only; the opt-in `NUMENOR_E2E=1` test (ticket 08) should cover the kit config.
- The end-to-end tests replay the tools' real output formats through a scripted runner rather than running the tools.
