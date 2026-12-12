# 07: The loosening guard and `numenor approve-loosening`

**What to build:** `check` compares the project with the base branch and fails on anything looser (spec, "The ratchet" loosening; stories 21–23, 25; ADR 0003). The comparison is against the merge-base of `HEAD` and `numenor.json`'s `baseBranch`, read with `git show`. A loosening is: a baseline gaining a (file, rule) entry, an excluded file, a type baseline entry or a legacy module; the project's Ruff or basedpyright config gaining an `ignore`, `extend-ignore`, `per-file-ignores` or a lowered rule severity, or dropping `extend`/`extends`; `numenor.json` changing `pattern` or `package`. The failure lists every loosening.

The comparison is skipped with a printed note when the base branch has no `numenor.json` (the adoption branch) or when `HEAD` is the base branch; it fails with a clear message when the base branch ref cannot be found.

`numenor approve-loosening --reason "<why>"` computes the loosenings, writes `docs/adr/NNNN-loosen-<slug>.md` (next free number, creating `docs/adr/` if needed) with the reason, the list and a line `Númenor-loosening: <fingerprint>` (a hash of the sorted list), and the check accepts exactly the loosenings whose fingerprint an ADR added on the branch carries. With no loosenings it refuses.

**Blocked by:** 05, 06

**Status:** ready-for-agent

- [ ] Growing each kind of baseline on a feature branch fails the check, listing it
- [ ] Adding a Ruff `ignore` or lowering a basedpyright rule fails the check
- [ ] After `approve-loosening`, the same loosening passes; one more loosening fails again
- [ ] The check on the base branch and on an adoption branch prints the skip note
- [ ] A missing base branch fails with a message naming it
- [ ] Tested with throwaway git repos holding a base branch and a feature branch
