# 07: The loosening guard and `numenor approve-loosening`

**What to build:** `check` compares the project with the base branch and fails on anything looser (spec, "The ratchet" loosening; stories 21–23, 25; ADR 0003). The comparison is against the merge-base of `HEAD` and `numenor.json`'s `baseBranch`, read with `git show`. A loosening is: a baseline gaining a (file, rule) entry, an excluded file, a type baseline entry or a legacy module; the project's Ruff or basedpyright config gaining an `ignore`, `extend-ignore`, `per-file-ignores` or a lowered rule severity, or dropping `extend`/`extends`; `numenor.json` changing `pattern` or `package`. The failure lists every loosening.

The comparison is skipped with a printed note when the base branch has no `numenor.json` (the adoption branch) or when `HEAD` is the base branch; it fails with a clear message when the base branch ref cannot be found.

`numenor approve-loosening --reason "<why>"` computes the loosenings, writes `docs/adr/NNNN-loosen-<slug>.md` (next free number, creating `docs/adr/` if needed) with the reason, the list and a line `Númenor-loosening: <fingerprint>` (a hash of the sorted list), and the check accepts exactly the loosenings whose fingerprint an ADR added on the branch carries. With no loosenings it refuses.

**Blocked by:** 05, 06

**Status:** done

- [x] Growing each kind of baseline on a feature branch fails the check, listing it
- [x] Adding a Ruff `ignore` or lowering a basedpyright rule fails the check
- [x] After `approve-loosening`, the same loosening passes; one more loosening fails again
- [x] The check on the base branch and on an adoption branch prints the skip note
- [x] A missing base branch fails with a message naming it
- [x] Tested with throwaway git repos holding a base branch and a feature branch

## Comments

- `Git` port (`src/core/ports.ts`, `src/adapters/git.ts`): added `currentBranch` (`git symbolic-ref --quiet --short HEAD`), `resolveCommit` (`git rev-parse --verify --quiet --end-of-options <rev>^{commit}`), `mergeBase` (`git merge-base`) and `showFile` (`git show <rev>:<path>`). Base-branch resolution falls back to `refs/remotes/origin/<baseBranch>` when no local branch ref exists (for CI checkouts).
- Base-branch skip rule (`src/core/loosening.ts`): `HEAD` counts as on the base branch when the checked-out branch name equals `baseBranch`, or when `HEAD` is detached at the `baseBranch` commit. A newly cut feature branch with uncommitted edits (`currentBranch !== baseBranch`, `HEAD` commit equal to `baseBranch`) is therefore still checked against the merge-base rather than skipped.
- Config and baseline comparison (`src/core/toml-parse.ts`, `src/core/loosening.ts`): reads the merge-base snapshot via `git show` and the current working-tree snapshot via `FileSystem`, parsing `.ruff.toml`/`ruff.toml`/`pyproject.toml` (including multi-line arrays, dotted keys, inline tables and `[[tool.basedpyright.executionEnvironments]]`), `pyrightconfig.json`, `.basedpyright/baseline.json` (counted per normalized `(file, code)` so multiple entries of the same code on a file are tracked individually without false positives from line edits), and `numenor.json`. For basedpyright, `report*` rules without an explicit override on the base branch inherit the strict preset ceiling (`"error"`), and `typeCheckingMode` inherits `"strict"`.
- `check` (`src/core/check.ts`): gains the 11th step (`loosening guard`), printing the skip note when on the base branch or when `<merge-base>:numenor.json` is absent, failing with a message naming `baseBranch` when the ref or merge-base cannot be found, and listing every unapproved loosening otherwise.
- `numenor approve-loosening --reason "<why>"` (`src/core/approve-loosening.ts`, `src/core/cli.ts`): refuses when `--reason` is missing/blank or there are no loosenings, otherwise writes `docs/adr/NNNN-loosen-<slug>.md` with the reason, sorted loosenings and `Númenor-loosening: <sha256>`. `check` accepts a fingerprint only from a `docs/adr/*.md` file that did not exist at the merge-base, so older ADRs from previous branches cannot approve new loosenings.
- Verified end-to-end against real `git`, `uv`, `ruff`, `basedpyright --writebaseline`, `lint-imports` and `pytest` on a throwaway repository in addition to the Vitest suites (`test/loosening.test.ts`, `test/check.test.ts`, `test/cli.test.ts`).
- Review: verified the base-branch vs freshly cut feature-branch check and basedpyright severity comparison against real `basedpyright` 1.40.2 (`pyrightconfig.json` and `pyproject.toml`), removed a duplicate skip branch in `src/core/toml-parse.ts`, required non-empty `baseBranch` in `readSettings`, normalized ADR lines to NFC (and skipped directories) in `findApprovingAdr`, and added standalone `ruff.toml`/`pyrightconfig.json` coverage.
- Human review: the real-git tests in "the loosening guard and approve-loosening" took 5–7 s each and hit Vitest's 5 s default timeout, so that block now has a 30 s timeout. Checked end to end on a throwaway repo with real tools: the skip notes on main and on the adoption branch, a failure listing an added `extend-ignore` and legacy module, `approve-loosening` writing the ADR and the guard accepting it, a lowered basedpyright rule failing again, and the refusal with no loosenings.
