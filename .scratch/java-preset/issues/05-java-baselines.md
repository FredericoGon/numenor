# 05: Java baselines and the ratchet

**What to build:** ADR 0014. At `init`, record `.numenor-baseline/format.json` (files Spotless would change) and `lint.json` (counts per file and rule from Checkstyle's report and Error Prone's diagnostics); the check compares each run with them, fails on a new violation and on a stale entry, and `numenor baseline --shrink` removes stale entries. Nullness needs no file: unmarked legacy packages are skipped, layer packages are `@NullMarked`, and a `[NullAway]` finding always fails and is never written to `lint.json`. `numenor baseline --report` lists Java debt through the shared report.

The list of unformatted files comes from a copy, not from `spotless:check`, which does not list them all (ADR 0014): copy the project folder without `target/`, commit the copy in a throwaway git repository with its own identity, run `spotless:apply` there and read the changed files from git. This replaces ticket 04's `spotless:check` step. The project's own files are never rewritten, and the copy is removed afterwards.

**Blocked by:** 04

**Status:** done

- [x] `init` on a project with 40 formatting and lint problems records them and the check then passes
- [x] A new violation in a baselined file fails; fixing one makes its entry stale and fails until `--shrink`
- [x] With more unformatted files than `spotless:check` lists (32 in ticket 02), `format.json` holds all of them, and the project's own files and git state are unchanged
- [x] A `[NullAway]` finding at adoption or later is never baselined and fails the check
- [x] `--report` lists per-file debt and totals, with legacy modules
- [x] Moving a legacy class into a layer, then `--shrink`, leaves a passing check and a smaller report
- [x] Tested through the CLI entry with replayed output

## Comments

- **Baseline file schemas & rule keys (`src/core/languages/java/baselines.ts`):** `.numenor-baseline/format.json` stores `{"files": ["src/..."]}` (sorted, project-relative paths) and `.numenor-baseline/lint.json` stores `{"files": {"src/...": {"checkstyle:<Rule>": n, "errorprone:<Check>": n}}}` (written only when non-empty and removed when shrunk to empty, matching `.numenor-baseline/types.json`). Prefixing rules with `checkstyle:` and `errorprone:` keeps the two tools strictly separated in `lint.json`, step judging, stale checks, and `--report` (Checkstyle `source` class names are shortened by stripping the package prefix and trailing `Check`). `[NullAway]` findings are split out before counting and never written to or covered by `lint.json`.
- **Format check on a throwaway copy (`src/core/ports.ts`, `src/adapters/filesystem.ts`, `src/adapters/git.ts`, `src/core/languages/language.ts`, `src/core/check.ts`):** added `copyToTempDir` / `removeDirectory` on `FileSystem` and `initSnapshot` / `modifiedFiles` on `Git`, plus an optional `runStep` hook and `StepRun` (`files?`) on `Language`. Replaces ticket 04's `spotless:check` step with `spotless` running `spotless:apply` inside a temp copy excluding top-level `target`, `.git`, and `node_modules`, committed in an isolated throwaway git repo with a local identity (`numenor` / `numenor@localhost`, `commit.gpgsign=false`, `core.autocrlf=false`). The copy is always removed in `finally`, and the file list is reused by `staleEntries` so Spotless runs once per `check`. Also pinned `<spotless.apply.skip>false</spotless.apply.skip>` in `kit/java/pom-profile.xml`.
- **Real Maven / JDK 21 verification:** ran `NUMENOR_E2E=1 npx vitest run test/e2e.test.ts -t "Java"` (passed in 157 s) and verified `init`, `format.json`, `lint.json`, `check`, `baseline --report`, stale-entry failure after fixing a violation, and `baseline --shrink` against real Maven 3.10.0 and OpenJDK 21.0.13 on a throwaway project with real Spotless, Checkstyle, and Error Prone findings.

- **Fixes after review:** the copy also holds the files above the project that Maven reads (local parent poms and the nearest `.mvn` settings) at the same relative place, so a project whose parent pom is one folder up can be adopted and checked. The copy's git repository adds ignored files too, because a project can track a file its `.gitignore` matches. The compile step's summary counts only the findings the baseline does not cover.
