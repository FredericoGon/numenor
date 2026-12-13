# 03: `init` runs the check and warns when it fails

**What to build:** Spec item 3 and story 4 (#14). At the end of `init`, after everything is written, run the same steps as `numenor check`. When every step passes, the summary says so. When a step fails, `init` still exits 0, and its summary lists the failing steps and the usual causes: dependencies not declared in `pyproject.toml`'s `dependencies`, and a missing `[tool.pytest.ini_options] pythonpath` when tests import modules from folders that are not packages. There is no flag to skip the check.

**Blocked by:** None

**Status:** done

- [x] After `init` on a project whose tests fail to import a dependency, the summary names the pytest step and both causes, and the exit code is 0
- [x] After `init` on a project whose check passes, the summary says the check passed
- [x] Tested end to end through the CLI with replayed tool output

## Comments

- `check` now exposes `runCheckSteps`; `init` calls it after writing everything and `uv lock`/baselines, so `init` and `check` run identical steps.
- The failing-pytest output in the test is hand-written (no pytest available in the sandbox); a human may want to run `init` once on a real project with an undeclared dependency.
