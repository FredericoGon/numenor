# 08: `numenor upgrade` and upgrade-only branches

**What to build:** Moving a project to the installed kit version (spec, "The ratchet" upgrade-only branch; stories 24, 26, 27; ADR 0002). `numenor upgrade` refuses with uncommitted changes, then rewrites `.numenor/` and the `numenor` dependency group for the installed version, runs `uv lock`, re-runs the baseline steps so violations the new version finds are added to the baselines, and lists what was added. It touches nothing else.

In `check`, a branch is upgrade-only when the pinned kit version differs from the base branch and every changed file is kit-owned, a baseline, `package.json`, `package-lock.json`, `pyproject.toml` or `uv.lock`. On such a branch baseline growth is not a loosening; any other change makes it a normal branch again.

**Blocked by:** 07

**Status:** ready-for-agent

- [ ] With a newer kit whose preset adds a rule, `upgrade` leaves `check` passing and lists the new baseline entries
- [ ] That branch passes the loosening guard; the same baseline growth plus a source change fails it
- [ ] `upgrade` leaves the project's own configs and source untouched (diff checked)
- [ ] Tested with two kit versions served from fixtures
