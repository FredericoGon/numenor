# 05: Baselines for lint, format and types, with stale detection

**What to build:** The ratchet for existing code's lint, format and type violations (spec, "The ratchet"; stories 9, 19, 29; ADR 0003). At `init`:

- **Lint**: run Ruff with `--config "lint.extend-per-file-ignores = {}"` and write each (file, rule) violation into the project's `lint.extend-per-file-ignores`.
- **Format**: files `ruff format --check` would change go into `format.exclude`.
- **Types**: run `basedpyright --writebaseline`.

In `check`, a stale entry fails the step with the entry named and `numenor baseline --shrink` as the fix: a lint (file, rule) with no violation when the ignores are emptied, an excluded file that is already formatted, a type baseline entry with no matching error in basedpyright's `--outputjson` output with the baseline ignored. `numenor baseline --shrink` removes every stale entry from these three baselines and prints what it removed.

**Blocked by:** 04

**Status:** done

- [x] `init` on a fixture project with lint, format and type violations leaves `check` passing
- [x] A new violation in a new file fails the check; the same violation already in the baseline does not
- [x] Fixing a baselined violation fails the check as stale until `baseline --shrink` runs, then it passes
- [x] Tested against captured real tool output (ticket 04's fixtures, extended with violating projects)

## Comments

- **Ruff override does not work as the spec says.** Verified with ruff 0.17.7: `--config "lint.extend-per-file-ignores = {}"` is merged into the project's per-file ignores, so it empties nothing (the baselined run still printed no violations). `init`, `check` and `baseline --shrink` instead write a temporary `.numenor-ruff-unbaselined.toml` in the project root (the project's Ruff settings without the recorded lint entries and excluded files; for a `pyproject.toml` it converts the `[tool.ruff]` tables), pass it with `--config`, and delete it afterwards. It is used for both the lint and the format measurement. ADR 0003 / the spec text may deserve a wording fix.
- Measurement commands (all through `uv run --group numenor`): `ruff check --config <tmp> --output-format json`, `ruff format --check --config <tmp> --output-format json` (entries with code `unformatted`), `basedpyright --outputjson --baselinefile .basedpyright/none.json` (a missing file, so the baseline is ignored), and `basedpyright --writebaseline` at init.
- Type baseline stale rule: per (file, rule code), entries beyond the number of current diagnostics are stale; exact range matches are kept first. basedpyright baselines warnings too, so warnings count. `--shrink` edits `.basedpyright/baseline.json` directly rather than re-running `--writebaseline`, which would also add new errors.
- `format.exclude` entries that are not a single `.py`/`.pyi` file (folders, globs) are never treated as baseline entries, so they are neither shrunk nor reported stale.
- `check` now has nine steps: the three baseline steps are new ("lint/format/type baseline has no stale entries"). A tool that cannot be run makes all three fail with the reason.
- `numenor baseline --report` stays "not yet available" (ticket 09).
- Fixtures: `npm run fixtures` now also records `init`'s commands (`initSteps`), the `.basedpyright/baseline.json` init wrote, and variants from `test/fixtures/overlays/<project>/<variant>/` (files copied over the adopted project before `check`): `legacy` (lint, format and type violations), `legacy.new-violation`, `legacy.fixed`, `broken.new-code`. The old `broken` project's lint and type errors moved into an overlay, because `init` now baselines them. All output is real (ruff 0.17.7, basedpyright 1.40.2).

- The run's reviewer failed on a provider quota before reviewing; the branch was reviewed by hand instead (real end-to-end: adopt, fix a file, stale entries reported, `baseline --shrink`, check passes) and its pull request opened by hand.
