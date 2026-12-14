# 05: Java baselines and the ratchet

**What to build:** ADR 0014. At `init`, record `.numenor-baseline/format.json` (files Spotless would change) and `lint.json` (counts per file and rule from Checkstyle's report and Error Prone's diagnostics); the check compares each run with them, fails on a new violation and on a stale entry, and `numenor baseline --shrink` removes stale entries. Nullness needs no file: unmarked legacy packages are skipped, layer packages are `@NullMarked`. `numenor baseline --report` lists Java debt through the shared report. Use the fallback in ADR 0014 for format if ticket 02 found Spotless output unparseable.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] `init` on a project with 40 formatting and lint problems records them and the check then passes
- [ ] A new violation in a baselined file fails; fixing one makes its entry stale and fails until `--shrink`
- [ ] `--report` lists per-file debt and totals, with legacy modules
- [ ] Moving a legacy class into a layer, then `--shrink`, leaves a passing check and a smaller report
- [ ] Tested through the CLI entry with replayed output

