# 03: `numenor init` adopts a clean Python project

**What to build:** The first tracer bullet of adoption, on a Python project that has no violations yet (spec, "Files in an adopted project", "Presets"; stories 1–8, 10, 15; ADRs 0002, 0004, 0005). `numenor init --python --pattern hexagonal --package <name> [--base-branch <branch>]`:

- refuses, with the reason and without writing anything: outside a git repository, with uncommitted changes to tracked files, without `uv`, with a project Python older than 3.12, or with a missing flag (listing the required flags);
- creates a minimal `pyproject.toml` when there is none, and sets `requires-python = ">=3.12"` when it is missing;
- writes the kit's Python presets from `kit/python/` (`ruff.toml`, `basedpyright.toml`, `versions.json` with exact pins of ruff, basedpyright, import-linter, pytest and pytest-cov at their newest releases) into `.numenor/`, plus the generated `.numenor/importlinter.toml` and `.numenor/README.md`;
- writes the `numenor` dependency group from `versions.json`, and runs `uv lock`;
- adds `extend = ".numenor/ruff.toml"` to the project's Ruff config (existing `ruff.toml`/`.ruff.toml`, else `[tool.ruff]` in `pyproject.toml`) and `extends = ".numenor/basedpyright.toml"` to its basedpyright config;
- writes `numenor.json`, creates `<package>/{core,adapters,entrypoints}/__init__.py` (under `src/` when the project already uses it), and adds `"check": "numenor check"` to `package.json`;
- reports tool configs it found and left alone (for example `[tool.mypy]`).

Generating `.numenor/` is a pure function in `core` of the kit version and `numenor.json`, so ticket 04 can regenerate it. Baselines, pages, guidance and the ADR are later tickets.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] On a throwaway git repo with only a `.py` script, `init` writes every file in the spec's table that this ticket covers, and `git status` shows only those
- [ ] Each refusal gives its reason and leaves the tree unchanged
- [ ] An existing `ruff.toml` is extended rather than replaced, and other project settings in it survive
- [ ] Running `init` twice refuses the second time, because the tree is no longer clean
- [ ] Tested through the CLI entry against temporary git repos, with the process-runner port faked
