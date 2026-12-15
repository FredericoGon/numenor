# 05: Java baselines and the ratchet

**What to build:** ADR 0014. At `init`, record `.numenor-baseline/format.json` (files Spotless would change) and `lint.json` (counts per file and rule from Checkstyle's report and Error Prone's diagnostics); the check compares each run with them, fails on a new violation and on a stale entry, and `numenor baseline --shrink` removes stale entries. Nullness needs no file: unmarked legacy packages are skipped, layer packages are `@NullMarked`, and a `[NullAway]` finding always fails and is never written to `lint.json`. `numenor baseline --report` lists Java debt through the shared report.

The list of unformatted files comes from a copy, not from `spotless:check`, which does not list them all (ADR 0014): copy the project folder without `target/`, commit the copy in a throwaway git repository with its own identity, run `spotless:apply` there and read the changed files from git. This replaces ticket 04's `spotless:check` step. The project's own files are never rewritten, and the copy is removed afterwards.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] `init` on a project with 40 formatting and lint problems records them and the check then passes
- [ ] A new violation in a baselined file fails; fixing one makes its entry stale and fails until `--shrink`
- [ ] With more unformatted files than `spotless:check` lists (32 in ticket 02), `format.json` holds all of them, and the project's own files and git state are unchanged
- [ ] A `[NullAway]` finding at adoption or later is never baselined and fails the check
- [ ] `--report` lists per-file debt and totals, with legacy modules
- [ ] Moving a legacy class into a layer, then `--shrink`, leaves a passing check and a smaller report
- [ ] Tested through the CLI entry with replayed output

