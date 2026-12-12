# 05: Baselines for lint, format and types, with stale detection

**What to build:** The ratchet for existing code's lint, format and type violations (spec, "The ratchet"; stories 9, 19, 29; ADR 0003). At `init`:

- **Lint**: run Ruff with `--config "lint.extend-per-file-ignores = {}"` and write each (file, rule) violation into the project's `lint.extend-per-file-ignores`.
- **Format**: files `ruff format --check` would change go into `format.exclude`.
- **Types**: run `basedpyright --writebaseline`.

In `check`, a stale entry fails the step with the entry named and `numenor baseline --shrink` as the fix: a lint (file, rule) with no violation when the ignores are emptied, an excluded file that is already formatted, a type baseline entry with no matching error in basedpyright's `--outputjson` output with the baseline ignored. `numenor baseline --shrink` removes every stale entry from these three baselines and prints what it removed.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] `init` on a fixture project with lint, format and type violations leaves `check` passing
- [ ] A new violation in a new file fails the check; the same violation already in the baseline does not
- [ ] Fixing a baselined violation fails the check as stale until `baseline --shrink` runs, then it passes
- [ ] Tested against captured real tool output (ticket 04's fixtures, extended with violating projects)
