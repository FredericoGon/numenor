# 06: Legacy modules and the architecture ratchet

**What to build:** The architecture side of the ratchet (spec, "Presets" import-linter, "The ratchet" architecture; stories 9, 20; ADRs 0003, 0005). At `init`, every Python module or package outside `<package>/{core,adapters,entrypoints}` is listed in `numenor.json` as `legacyModules`, excluding `tests/`, `.venv/`, `.numenor/`, `<package>/__init__.py` and `<package>/__main__.py`. The generated `.numenor/importlinter.toml` holds:

- a `layers` contract `entrypoints` → `adapters` → `core` within `<package>`;
- a `forbidden` contract: `core` may not import any legacy module, nor `subprocess`, `socket`, `http`, `urllib`, `requests`, `httpx`, `aiohttp`;
- `adapters` may not import `entrypoints`.

`check` gains a module-placement step: it fails on a module outside the layers that is not in `legacyModules`, and on a listed legacy module that no longer exists (stale; `baseline --shrink` removes it and regenerates `.numenor/importlinter.toml`).

**Blocked by:** 04

**Status:** done

- [x] `init` on a fixture project with top-level scripts and packages lists them all as legacy and `check` passes
- [x] `core` importing a legacy module or `requests` fails the check; `entrypoints` importing `core` passes
- [x] A new top-level module fails the check, naming it
- [x] Moving a legacy module into `adapters` fails as stale until `baseline --shrink`, then passes
- [x] import-linter output parsing tested against captured real output

## Comments

- Legacy module discovery (`src/core/module-placement.ts`): walks the project through `FileSystem.readDirectory`, recording every `.py` module (`foo/bar.py` → `foo.bar`) and package (`foo/__init__.py` → `foo`) outside `<package>/{core,adapters,entrypoints}`, excluding `tests/`, `node_modules/`, hidden folders (`.venv/`, `.numenor/`, `.basedpyright/`, etc.), `__pycache__/`, `*.egg-info`, `<package>/__init__.py` and `<package>/__main__.py`. When `packageRoot` is `"src"`, modules under `src/` are named relative to `src/`.
- `.numenor/importlinter.toml` (`src/core/kit-files.ts`): verified against real import-linter 2.17 that `forbidden_modules` rejects dotted submodules of packages outside `root_package` (`subpackages of external packages are not valid`), while forbidding their top-level name forbids every submodule too. External `legacyModules` entries therefore collapse to their top-level segment in `forbidden_modules`, and entries inside `<package>` use `<package>.<child>` (covering direct modules and regular subpackages, while skipping folders without `__init__.py` that Grimp does not index). `numenor.json` keeps every module and package so new files inside a legacy package still fail `check` and partial moves still shrink the baseline.
- `check` now has 10 steps: `module placement` fails on new modules outside the layers and on stale `legacyModules` entries (printing `numenor baseline --shrink`). Failed `lint-imports` runs use `parseImportLinterOutput` to report broken contracts or missing-module errors in the summary.
- `numenor baseline --shrink` removes stale `legacyModules` entries from `numenor.json` and regenerates `.numenor/importlinter.toml`.
- Fixtures: added `test/fixtures/projects/arch` (top-level script, top-level package, in-package legacy module, `entrypoints` importing `core`) with five overlays (`core-imports-legacy`, `core-imports-requests`, `adapters-imports-entrypoints`, `new-top-level`, `moved-to-adapters` including post-shrink capture), all captured with real uv and import-linter 2.17, and refreshed `clean`, `broken` and `legacy`.
- The run's reviewer stopped on a provider quota before reviewing; the branch was reviewed by hand (real end-to-end: legacy modules recorded at init, `core` importing a legacy module breaks the contract, a new top-level script fails module placement) and its pull request opened by hand.
