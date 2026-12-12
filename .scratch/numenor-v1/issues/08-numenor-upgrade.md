# 08: `numenor upgrade` and upgrade-only branches

**What to build:** Moving a project to the installed kit version (spec, "The ratchet" upgrade-only branch; stories 24, 26, 27; ADR 0002). `numenor upgrade` refuses with uncommitted changes, then rewrites `.numenor/` and the `numenor` dependency group for the installed version, runs `uv lock`, re-runs the baseline steps so violations the new version finds are added to the baselines, and lists what was added. It touches nothing else.

In `check`, a branch is upgrade-only when the pinned kit version differs from the base branch and every changed file is kit-owned, a baseline, `package.json`, `package-lock.json`, `pyproject.toml` or `uv.lock`. On such a branch baseline growth is not a loosening; any other change makes it a normal branch again.

**Blocked by:** 07

**Status:** done

- [x] With a newer kit whose preset adds a rule, `upgrade` leaves `check` passing and lists the new baseline entries
- [x] That branch passes the loosening guard; the same baseline growth plus a source change fails it
- [x] `upgrade` leaves the project's own configs and source untouched (diff checked)
- [x] Tested with two kit versions served from fixtures

## Comments

- The pinned kit version is read from `.numenor/README.md` ("managed by Númenor <version>") on the base branch and in the working tree; `upgrade` rewrites it, so no extra file is needed.
- "Baseline" files for the upgrade-only rule are `numenor.json`, `.basedpyright/baseline.json` and a standalone `ruff.toml`/`.ruff.toml` when the project has one (the Ruff baseline lives there instead of `pyproject.toml`). The changed-file list (new `Git.changedFiles`) includes uncommitted and untracked files.
- On an upgrade-only branch only baseline growth is forgiven; added ignores, lowered severities and `pattern`/`package` changes still count as loosenings.
- `upgrade` only adds to the lint and format baselines. The type baseline is rewritten by `basedpyright --writebaseline`, as in `init`.
- Tests serve two kit versions (the shipped kit and a copy whose preset adds a rule) and replay the real captured `legacy` tool output. Nothing here was run against real uv and tools in this sandbox, so a human should try `numenor upgrade` once with real tools (the opt-in end-to-end ticket covers it).
- Human review: tried with real uv and tools on a throwaway repo, with a newer kit (0.0.1) whose Ruff preset adds `T201`. `upgrade` refused with an uncommitted change, then rewrote `.numenor/README.md` and `.numenor/ruff.toml`, added only `tool.py T201` to the baseline in `pyproject.toml`, and `check` passed all 11 steps on the committed upgrade-only branch. Adding a source file to that branch made the loosening guard fail on the same baseline entry.
