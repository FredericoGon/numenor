# 06: Legacy modules and the architecture ratchet

**What to build:** The architecture side of the ratchet (spec, "Presets" import-linter, "The ratchet" architecture; stories 9, 20; ADRs 0003, 0005). At `init`, every Python module or package outside `<package>/{core,adapters,entrypoints}` is listed in `numenor.json` as `legacyModules`, excluding `tests/`, `.venv/`, `.numenor/`, `<package>/__init__.py` and `<package>/__main__.py`. The generated `.numenor/importlinter.toml` holds:

- a `layers` contract `entrypoints` → `adapters` → `core` within `<package>`;
- a `forbidden` contract: `core` may not import any legacy module, nor `subprocess`, `socket`, `http`, `urllib`, `requests`, `httpx`, `aiohttp`;
- `adapters` may not import `entrypoints`.

`check` gains a module-placement step: it fails on a module outside the layers that is not in `legacyModules`, and on a listed legacy module that no longer exists (stale; `baseline --shrink` removes it and regenerates `.numenor/importlinter.toml`).

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] `init` on a fixture project with top-level scripts and packages lists them all as legacy and `check` passes
- [ ] `core` importing a legacy module or `requests` fails the check; `entrypoints` importing `core` passes
- [ ] A new top-level module fails the check, naming it
- [ ] Moving a legacy module into `adapters` fails as stale until `baseline --shrink`, then passes
- [ ] import-linter output parsing tested against captured real output
