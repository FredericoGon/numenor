# Python code-quality standards: small CLI tools and libraries

Researched 2026-12-06 from primary sources only (python.org, peps.python.org, packaging.python.org, the tools' own docs, repos and changelogs, and PyPI metadata). Every claim carries its source inline. Lines marked **(synthesis)** are my recommendation built from the sourced facts, not a statement any single source makes.

Versions as of 2026-12-06 (PyPI JSON API `https://pypi.org/pypi/<pkg>/json`, `info.version` and upload date): CPython 3.15.2 (2026-10-25), uv 0.13.13 (2026-12-04), uv-build 0.13.13, pip 26.3 (2026-11-02), Ruff 0.17.6 (2026-11-19), Black 26.12.0 (2026-12-06), ty 1.2.0 (2026-12-05), mypy 2.4.1 (2026-10-28), Pyright 1.1.414 (2026-09-10), Pyrefly 1.5.2 (2026-12-03), pytest 9.2.0 (2026-10-27), coverage 7.18.0 (2026-11-29), pytest-cov 7.1.0 (2026-03-21), import-linter 2.17 (2026-11-18), pre-commit 4.7.0 (2026-10-12), pylint 4.1.5 (2026-11-29), hatchling 1.33.0, setuptools 84.2.1, pytype 2024.10.11 (last release).

---

## Summary: recommended baseline for a small Python CLI / library

**The main constraint:** some scientific libraries lag new CPython releases. Python 3.12 is security-only but supported until 2028-10 (https://devguide.python.org/versions/), and every tool below runs on 3.12: the highest `requires_python` floor among them is `>=3.11` (coverage, pre-commit, import-linter, Black; PyPI metadata). **(synthesis)** Pick the newest CPython your dependencies support, and set `requires-python` to the oldest version you actually test.

| Concern | Recommendation | Source |
|---|---|---|
| Python version | Develop on 3.14 (bugfix, a year of patches) or 3.15 (bugfix, released 2026-10-09). Use 3.12 or 3.13 (security-only) only when a dependency forces it. | https://devguide.python.org/versions/, https://www.python.org/downloads/ |
| Project layout | `src/<package>/` + `tests/` + `pyproject.toml`. This is what `uv init` and the PyPA tutorial generate, and what pytest "strongly" recommends. | https://docs.astral.sh/uv/concepts/projects/init/, https://packaging.python.org/en/latest/tutorials/packaging-projects/, https://docs.pytest.org/en/stable/explanation/goodpractices.html |
| Project / env / lock tool | uv: `uv init` (app with `[project.scripts]`), `[dependency-groups] dev`, `uv.lock`, and `uv sync --locked` in CI. Build backend: `uv_build` (pure Python) or hatchling. The plain-PyPA alternative is pip + venv. | https://docs.astral.sh/uv/concepts/projects/dependencies/, https://docs.astral.sh/uv/concepts/build-backend/, https://packaging.python.org/en/latest/guides/tool-recommendations/ |
| Linter + rule sets | Ruff 0.17. Its default set (since 0.16.0) has about 410 rules across 37 linters. **(synthesis)** Keep the default set and add `D` with `convention = "google"`, `ANN`, and `TID` (with `ban-relative-imports = "all"`). | https://docs.astral.sh/ruff/default-rules/, https://github.com/astral-sh/ruff/blob/main/changelogs/0.16.x.md |
| Formatter | `ruff format`, a near drop-in for Black (">99.9% of lines formatted identically" on Django and Zulip) | https://docs.astral.sh/ruff/formatter/ |
| Type checker + mode | mypy 2.4 with `strict = true` (the most established option, with documented strict semantics). ty 1.x (stable since 2026-12-01) with `[tool.ty.rules] all = "error"`, or Pyrefly with `preset = "strict"`, are the fast alternatives. **(synthesis)** Run one checker in CI. | https://mypy.readthedocs.io/en/stable/command_line.html, https://github.com/astral-sh/ty/blob/main/CHANGELOG.md, https://pyrefly.org/en/docs/configuration/ |
| Tests + coverage | pytest 9 with native `[tool.pytest]` TOML, `strict = true`, and `--import-mode=importlib`. coverage.py with `branch = true` and `fail_under`, via pytest-cov or `coverage run -m pytest`. | https://docs.pytest.org/en/stable/reference/customize.html, https://docs.pytest.org/en/stable/changelog.html, https://coverage.readthedocs.io/en/latest/config.html |
| Architecture rules | import-linter (`layers`, `forbidden`, `independence`, `protected`, `acyclic_siblings` contracts) in `[tool.importlinter]`. Ruff `TID251` banned-api for single-module bans. | https://github.com/import-linter/import-linter/blob/main/docs/get_started/configure.md, https://docs.astral.sh/ruff/rules/banned-api/ |
| Hooks / CI | pre-commit with `ruff-pre-commit` (`ruff-check --fix` before `ruff-format`), `ty-pre-commit` or `mirrors-mypy`, and the import-linter hook. In CI: `pre-commit run --all-files` or the individual commands, plus `uv sync --locked` and `uv run pytest`. | https://docs.astral.sh/ruff/integrations/, https://github.com/astral-sh/ty-pre-commit, https://pre-commit.com/, https://docs.astral.sh/uv/guides/integration/github/ |

---

## Java to Python mapping

| Java tool / practice | Python equivalent | Source |
|---|---|---|
| Google Java Style Guide | PEP 8 (the base standard) + Google Python Style Guide (stricter, opinionated) | https://peps.python.org/pep-0008/, https://google.github.io/styleguide/pyguide.html |
| google-java-format / Spotless | `ruff format` (Black-compatible) or Black. Google's guide says "many teams" use Black or Pyink. | https://docs.astral.sh/ruff/formatter/, https://google.github.io/styleguide/pyguide.html |
| Checkstyle (style, naming, Javadoc) | Ruff rule sets `E`/`W` (pycodestyle), `N` (pep8-naming), `D` (pydocstyle, with `convention = "google"`), `I` (isort) | https://docs.astral.sh/ruff/rules/, https://docs.astral.sh/ruff/settings/ |
| SpotBugs / Error Prone | Ruff `B` (bugbear), `F` (pyflakes), `S` (bandit), `PL` (pylint subset), `RUF`. pylint itself is what Google's guide mandates. | https://docs.astral.sh/ruff/faq/, https://google.github.io/styleguide/pyguide.html |
| `javac` strictness (`-Xlint -Werror`) | A static type checker in strict mode: `mypy --strict`, Pyright `typeCheckingMode = "strict"`, ty `all = "error"`, or Pyrefly `preset = "strict"`. Python itself ignores annotations at runtime. | https://mypy.readthedocs.io/en/stable/command_line.html, https://github.com/microsoft/pyright/blob/main/docs/configuration.md, https://docs.astral.sh/ty/reference/configuration/, https://pyrefly.org/en/docs/configuration/, https://peps.python.org/pep-0008/ |
| ArchUnit | import-linter contracts (`layers`, `forbidden`, `independence`, `protected`, `acyclic_siblings`, `private_modules`). Ruff `TID251` banned-api for simple bans. | https://github.com/import-linter/import-linter/tree/main/docs/contract_types, https://docs.astral.sh/ruff/rules/banned-api/ |
| Maven / Gradle (build, deps, lock) | `pyproject.toml` + a build backend (uv_build, hatchling, setuptools, flit, pdm). uv for environments and locking (`uv.lock`); the standard lock format is `pylock.toml`. | https://packaging.python.org/en/latest/tutorials/packaging-projects/, https://docs.astral.sh/uv/concepts/projects/init/, https://packaging.python.org/en/latest/specifications/pylock-toml/ |
| Maven enforcer (`requireJavaVersion`) | `requires-python` in `[project]`. Ruff and ty infer their target version from it. `uv lock --check` / `--locked` act as the lock-freshness gate. | https://packaging.python.org/en/latest/guides/writing-pyproject-toml/, https://docs.astral.sh/ruff/configuration/, https://docs.astral.sh/ty/reference/configuration/, https://github.com/astral-sh/uv/blob/main/docs/concepts/projects/sync.md |
| JUnit 5 | pytest 9 | https://docs.pytest.org/en/stable/changelog.html |
| JaCoCo | coverage.py (+ pytest-cov) | https://coverage.readthedocs.io/en/latest/config.html, https://github.com/pytest-dev/pytest-cov |
| Git hooks / Maven `verify` phase | pre-commit (`.pre-commit-config.yaml`) | https://pre-commit.com/ |
| Javadoc conventions | PEP 257 (docstring conventions) + Google `Args:` / `Returns:` / `Raises:` sections | https://peps.python.org/pep-0257/, https://google.github.io/styleguide/pyguide.html |

---

## 1. Python versions

**Status** (https://devguide.python.org/versions/, https://www.python.org/downloads/)

| Branch | Status | First release | End of life | Latest |
|---|---|---|---|---|
| 3.16 (main) | feature / pre-release | 2027-10-06 (planned) | 2032-10 | n/a |
| 3.15 | bugfix | 2026-10-09 | 2031-10 | 3.15.2 (2026-10-25) |
| 3.14 | bugfix | 2025-10-07 | 2030-10 | 3.14.10 (2026-10-25) |
| 3.13 | security | 2024-10-07 | 2029-10 | 3.13.18 |
| 3.12 | security | 2023-10-02 | 2028-10 | 3.12.16 |
| 3.11 | security | 2022-10-24 | 2027-10 | 3.11.18 |
| 3.10 | **end of life** | 2021-10-04 | 2026-10-01 | 3.10.22 (final) |

- The devguide marks future EOL dates as "scheduled and can be adjusted" (https://devguide.python.org/versions/).
- 3.15 schedule (PEP 790, last modified 2026-11-18): 3.15.3 is expected 2026-12-08, with bugfix releases about every two months until 3.15.14 (2028-10-03), then source-only security fixes until about October 2031 (https://peps.python.org/pep-0790/).
- 3.14 schedule (PEP 745): regular bugfix releases with binary installers end with 3.14.16 on 2027-10-05; security fixes continue until about October 2030 (https://peps.python.org/pep-0745/).
- 3.15 headline features: PEP 810 explicit lazy imports (`lazy import json`), PEP 814 `frozendict`, PEP 661 `sentinel`, PEP 686 UTF-8 mode by default, and the PEP 799 `profiling` package. Typing additions are PEP 728 (TypedDict extra items), PEP 747 `TypeForm` and PEP 800 (disjoint bases) (https://docs.python.org/3.15/whatsnew/3.15.html).

**What to target for a small CLI tool**
- **(synthesis)** For an application you install yourself, develop and pin (`.python-version`) on the newest version all dependencies support: 3.14, or 3.15 once its wheels exist for your dependencies. A library should set `requires-python` to the oldest *supported* version it tests, today `>=3.11` or `>=3.12`.
- PyPA advises: "Think twice before applying an upper bound" on `requires-python` (https://packaging.python.org/en/latest/guides/writing-pyproject-toml/).
- 3.12 remains a legitimate floor for numba-style dependencies until 2028-10.

## 2. Project setup and packaging

**Layout**
- PyPA's "src layout vs flat layout" page (https://packaging.python.org/en/latest/discussions/src-layout-vs-flat-layout/) does **not** pick one:
  - The src layout prevents accidental imports of the in-development code from the current directory, and keeps non-importable files out of editable installs.
  - The flat layout is simpler and lets you run code without installing it. A CLI under `src/` "can not be run directly from the source tree" without installation.
- In practice, every PyPA / tool default now uses `src/`:
  - The PyPA packaging tutorial uses `src/example_package_.../` + `tests/` (https://packaging.python.org/en/latest/tutorials/packaging-projects/).
  - `uv init` (app) and `uv init --lib` both create `src/<name>/`. uv "prefers to define a build system and place source files in a dedicated `src/<project_name>/` directory", which "avoids common points of confusion with the Python import system". Before v0.12, uv defined no build system for apps (https://docs.astral.sh/uv/concepts/projects/init/).
  - pytest "strongly" recommends the src layout (https://docs.pytest.org/en/stable/explanation/goodpractices.html).

**`pyproject.toml`**
- `[build-system]`: the tutorial shows Hatchling (default), setuptools `>=77.0.3`, Flit, PDM and `uv_build >=0.13,<0.14` (https://packaging.python.org/en/latest/tutorials/packaging-projects/).
- `[project]`: `name`, `version`, `requires-python`, `dependencies`, and `license = "MIT"` (an SPDX expression) + `license-files`. The legacy `license = {file/text}` table is deprecated (https://packaging.python.org/en/latest/guides/writing-pyproject-toml/).
- CLI commands go in `[project.scripts]` (same source). `uv init` generates `example-app = "example_app:main"` (https://docs.astral.sh/uv/concepts/projects/init/).
- Dev tooling goes in `[dependency-groups]` (PEP 735, Final, 2024-10-10; canonical spec now on packaging.python.org). These dependencies are not included in built distributions (https://peps.python.org/pep-0735/). Use `optional-dependencies` only for user-facing extras (https://packaging.python.org/en/latest/guides/writing-pyproject-toml/).
- Tool config lives in `[tool.<name>]` subtables (same source).

**Environment and dependency managers**
- PyPA's tool recommendations (https://packaging.python.org/en/latest/guides/tool-recommendations/):
  - "pip is the standard tool to install packages from PyPI"; use pipx for CLI apps.
  - "The standard tools to create and use virtual environments manually are virtualenv ... and venv".
  - Workflow tools (flit, hatch, nox, pdm, Pipenv, poetry, tox) are listed without picking one. **uv is not mentioned on that page.**
  - It "does not seek to steer the reader towards a particular tool" for build backends.
- PyPA's "Managing application dependencies" tutorial still uses **Pipenv**, and lists hatch, micropipenv, PDM, pip-tools, Poetry and uv as alternatives (https://packaging.python.org/en/latest/tutorials/managing-dependencies/).
- uv (0.13.13, PyPI classifier "Production/Stable"; still 0.x):
  - `uv add --dev pytest` writes to `[dependency-groups] dev`, which `uv run` / `uv sync` include by default (https://docs.astral.sh/uv/concepts/projects/dependencies/).
  - `uv lock --check` (equivalent to `--locked`) verifies the lock is current (https://github.com/astral-sh/uv/blob/main/docs/concepts/projects/sync.md).
- `uv_build` is "a great choice for most Python projects" but "currently only supports pure Python code". Use hatchling when you need build scripts or a flexible layout (https://docs.astral.sh/uv/concepts/build-backend/).
- pytest's own guidance: install into a venv with a `dev` dependency group, in editable mode (`pip install -e . --group dev` or `uv sync`) (https://docs.pytest.org/en/stable/explanation/goodpractices.html). pip has had `--group` since 25.1 (https://pip.pypa.io/en/stable/news/).

**Lock files and PEP 751**
- PEP 751 is Final (resolved 2025-03-31). The canonical spec is "pylock.toml Specification" on packaging.python.org (https://peps.python.org/pep-0751/).
  - File name: `pylock.toml` or `pylock.<name>.toml`.
  - History: April 2025 initial version; March 2026 clarification (https://packaging.python.org/en/latest/specifications/pylock-toml/).
- Adoption:
  - **pip:** `pip lock` (experimental) since 25.1. Installing with `-r pylock.toml` has been experimental since 26.1 (2026-04-26), and was extended in 26.2 and 26.3 (extras, `--group pylock.toml:docs`) (https://pip.pypa.io/en/stable/news/).
  - **uv:** `uv export --format pylock.toml` (not marked preview) (https://docs.astral.sh/uv/concepts/projects/export/), and `uv pip sync pylock.toml` (https://github.com/astral-sh/uv/blob/main/docs/pip/compile.md). uv's native `uv.lock` remains the project lockfile; "The uv.lock format is more powerful" than requirements.txt (https://docs.astral.sh/uv/concepts/projects/export/).
  - **PyPA's own pages:** the recommendations page still names only pip-tools and Pipenv as lock-file tools (https://packaging.python.org/en/latest/guides/tool-recommendations/).
- **(synthesis)** With uv, commit `uv.lock`. Export `pylock.toml` only if a consumer needs the standard format.

## 3. Linting and formatting

**Ruff** (0.17.6; https://github.com/astral-sh/ruff/releases)
- Scope: "over 900 lint rules" (https://docs.astral.sh/ruff/rules/). Ruff "can also replace Black, isort, yesqa, eradicate, and most of the rules implemented in pyupgrade". It can replace Flake8 used with few plugins. It is "not a 'pure' drop-in replacement for Pylint" (at least 209 overlapping rules), and it does not support custom rules (https://docs.astral.sh/ruff/faq/).
- "Ruff is a linter, not a type checker ... use Ruff in conjunction with a type checker, like ty, Mypy, Pyright or Pyre" (same source).
- **Default rules changed in 0.16.0 (2026-07-23)**:
  - The default set grew from 59 to 413 rules.
  - 18 opinionated `E`/`F` rules left the default set: E401, E402, E701-E703, E711-E714, E721, E731, E741-E743, F403, F405, F406 and F722 (https://github.com/astral-sh/ruff/blob/main/changelogs/0.16.x.md).
  - 0.17.0 (2026-10-09) removed seven `DTZ` rules from the defaults and re-added F406 (https://github.com/astral-sh/ruff/blob/main/CHANGELOG.md).
  - The Default Rules page now lists about 407 rules across 37 linters: YTT, ASYNC, S, BLE, B, C4, DTZ, T10, EXE, FA, INT, ISC, LOG, G, PIE, PYI, PT, RET, SIM, TC, PTH, FLY, I, N, PERF, E/W (only E722, E902, W605), D, F, PGH, PL, UP, FURB, RUF and TRY (https://docs.astral.sh/ruff/default-rules/).
- Selecting rules (https://docs.astral.sh/ruff/linter/):
  - `lint.select` replaces the defaults; `lint.extend-select` adds to them; `lint.ignore` subtracts. The docs prefer an explicit `select`.
  - Use `ALL` "with discretion", because new rules turn on automatically on upgrade.
  - Category selectors (`correctness`, `suspicious`, `security`, ...) and rule names are **preview-only**.
  - `--fix` applies only safe fixes; `--unsafe-fixes` opts in to the rest.
- Rule prefixes for the tools Ruff replaces (https://docs.astral.sh/ruff/rules/):

| Former tool | Ruff prefix |
|---|---|
| pycodestyle | `E`, `W` |
| pyflakes | `F` |
| isort | `I` |
| pyupgrade | `UP` |
| flake8-bugbear | `B` |
| pydocstyle | `D` (set `lint.pydocstyle.convention = "google" \| "numpy" \| "pep257"`; https://docs.astral.sh/ruff/settings/) |
| pep8-naming | `N` |
| flake8-annotations | `ANN` |
| flake8-tidy-imports | `TID` |
| flake8-bandit | `S` |
| flake8-pytest-style | `PT` |
| mccabe | `C90` |
| Pylint | `PL` |
| flake8-simplify / comprehensions / return / use-pathlib | `SIM` / `C4` / `RET` / `PTH` |
| tryceratops / flake8-print / eradicate | `TRY` / `T20` / `ERA` |

- Defaults: `line-length = 88`. `target-version` defaults to `py311` (changed from py310 in 0.17.0), and is inferred from `requires-python` when not set (https://docs.astral.sh/ruff/settings/, https://docs.astral.sh/ruff/configuration/).
- New suppression syntax since 0.16: `# ruff: ignore[F401]`, at the end of a line or on the preceding line (https://github.com/astral-sh/ruff/blob/main/changelogs/0.16.x.md).
- Config precedence: `.ruff.toml` > `ruff.toml` > `pyproject.toml` in the same directory. The closest file wins, with no merging unless you use `extend` (https://docs.astral.sh/ruff/configuration/).

**Ruff formatter**
- "Near drop-in replacement for Black". On Django and Zulip, ">99.9% of lines are formatted identically" (https://docs.astral.sh/ruff/formatter/).
- Documented deviations from Black (https://docs.astral.sh/ruff/formatter/black/):
  - Trailing end-of-line comments and pragma comments are handled differently.
  - Line width uses Unicode width.
  - Ruff formats inside f-strings.
  - Ruff merges implicit string concatenations when they fit on one line.
  - Ruff always removes blank lines at the start of a block.
- Lint rules to avoid alongside the formatter: W191, E111, E114, E117, D203, D206, D300, Q000-Q004, COM812, COM819, ISC002 (https://docs.astral.sh/ruff/formatter/).
- Since 0.16.0, it also formats Python code blocks in Markdown files by default (https://github.com/astral-sh/ruff/blob/main/changelogs/0.16.x.md).

**Black** (26.12.0, released 2026-12-06)
- Actively released (https://black.readthedocs.io/en/stable/change_log.html):
  - 26.1.0 (2026-01-18, PyPI) introduced the "2026 stable style".
  - 26.12.0 drops runtime support for Python 3.10 and builds 3.15 wheels.
  - The preview style is collecting feedback ahead of 27.1.0.
- The changelog does not mention Ruff. **(synthesis)** No reason to run both; use `ruff format` and keep Black only where Black-exact output matters.

## 4. Type checking

**mypy** (2.4.1)
- 2.0 was released 2026-05-06 (PyPI). It turned on `local_partial_types` and `strict_bytes` by default, changed `--allow-redefinition` to the former `-new` semantics, and dropped type checking for `--python-version 3.9` (https://mypy.readthedocs.io/en/stable/changelog.html).
- 2.4 (2026-10-01) made the native parser the default and added Python 3.15 support (same source).
- `--strict` turns on (https://mypy.readthedocs.io/en/stable/command_line.html): `--disallow-any-generics`, `--disallow-subclassing-any`, `--disallow-untyped-calls`, `--disallow-untyped-defs`, `--disallow-incomplete-defs`, `--check-untyped-defs`, `--disallow-untyped-decorators`, `--warn-redundant-casts`, `--warn-unused-ignores`, `--warn-return-any`, `--no-implicit-reexport`, `--strict-equality` and `--extra-checks`.
  - Not included: `--warn-unreachable`, `--disallow-any-expr`, `--disallow-any-explicit`, `--strict-equality-for-none`.
  - The list "may change between releases".
- Optional error codes worth enabling with `enable_error_code` (https://mypy.readthedocs.io/en/stable/error_code_list2.html): `ignore-without-code`, `redundant-expr`, `possibly-undefined`, `truthy-bool`, `explicit-override` (requires `@override`), `exhaustive-match`, `deprecated` and `unused-awaitable`.
- Config: `[tool.mypy] strict = true`, with `[[tool.mypy.overrides]] module = [...] ignore_missing_imports = true` for untyped dependencies (https://mypy.readthedocs.io/en/stable/config_file.html).
- For existing code, the docs give a staged roll-out toward `--strict` and say to run mypy in CI "as soon as possible", with a pinned version (https://mypy.readthedocs.io/en/stable/existing_code.html).

**Pyright** (1.1.414, 2026-09-09; https://github.com/microsoft/pyright/releases)
- `typeCheckingMode`: `off`, `basic`, `standard` (default) or `strict`. Configure it in `[tool.pyright]`; `pyrightconfig.json` wins if both exist. The `strict = [paths]` setting is equivalent to a `# pyright: strict` comment in each file (https://github.com/microsoft/pyright/blob/main/docs/configuration.md, https://github.com/microsoft/pyright/blob/main/docs/comments.md).
- Strict, compared with standard, turns these to error (same source, defaults table):
  - Strict list, dict and set inference.
  - `reportMissingTypeStubs`, `reportMissingParameterType`, `reportMissingTypeArgument`.
  - All `reportUnknown*` rules.
  - `reportUnnecessary{Cast,Comparison,Contains,IsInstance}`.
  - `reportUnused{Import,Variable,Function,Class,Expression}`.
  - `reportPrivateUsage`, `reportDeprecated`, `reportMatchNotExhaustive`, `reportConstantRedefinition`.
  - `reportUntyped*` decorators and base classes.
  - In strict mode, overrides may only *increase* severity.
- Release cadence slowed: the last release was 2026-09-09, and recent releases focus on a "type server" (https://github.com/microsoft/pyright/releases). The PyPI `pyright` package is a wrapper that installs the Node-based tool (PyPI metadata).

**ty** (Astral; 1.2.0)
- **1.0.0 was released 2026-12-01**: "the first stable release ... ready to recommend ty for production use to all users" (https://github.com/astral-sh/ty/blob/main/CHANGELOG.md).
  - Beta began 2025-12-16 (same source).
  - The 1.0 notes claim 95% of typing-conformance-suite test files pass, against 57% for mypy (Astral's own claim). They also add a versioning policy: patch releases are bug fixes only, and "Minor releases may include changes to type-checking behavior that introduce new type errors" (same source).
- Configuration (https://docs.astral.sh/ty/reference/configuration/, https://docs.astral.sh/ty/rules/):
  - `[tool.ty.rules]` accepts per-rule or `all = "error" | "warn" | "ignore"`.
  - `[tool.ty.environment] python-version` defaults to `requires-python`, then the environment, then `"3.15"`.
  - `[tool.ty.analysis]` has opt-in stricter options: `strict-generic-narrowing`, `strict-equality-semantics` and `return-type-inference`.
  - `baseline` is preview.
  - `terminal.error-on-warning` defaults to `true`.
  - **There is no single "strict" preset**; `all = "error"` is the closest.
- Run it with `uvx ty check` (https://docs.astral.sh/ty/).

**Pyrefly** (Meta; 1.5.2)
- 1.0.0 was published on PyPI on 2026-05-12. Releases are frequent (1.4.0 2026-10-14, 1.5.0 2026-11-18, 1.5.2 2026-12-02), with separate `-dev` pre-releases that "don't carry the same stability ... guarantees" (https://github.com/facebook/pyrefly/releases, PyPI).
- The FAQ calls its type system implementation "mature" and "battle-tested at scale" (it runs in CI for Instagram and PyTorch), but gives no conformance numbers (https://pyrefly.org/en/docs/pyrefly-faq/).
- Config goes in `[tool.pyrefly]` or `pyrefly.toml` (https://pyrefly.org/en/docs/configuration/):
  - `preset = "off" | "basic" | "legacy" | "default" | "strict" | "all"`. `strict` adds `strict-callable-subtyping` and raises `implicit-any`, `missing-override-decorator` and `unused-ignore` to errors.
  - `errors` table for per-code severity.
  - `min-severity = "warn"` makes warnings fail the run.
- It can read existing mypy and Pyright configs (https://pyrefly.org/en/docs/).
- The Google Python Style Guide now names Pyrefly as its example type checker (section 4 below).

**Typing PEPs relevant to strict code** (per the Python 3.15 `typing` docs: https://docs.python.org/3/library/typing.html)
- PEP 484: the foundation.
- PEP 526: variable annotations.
- PEP 544: Protocols (structural typing; the closest thing to Java interfaces without inheritance).
- PEP 585: `list[int]`.
- PEP 604: `X | Y`.
- PEP 586 / 591: `Literal` / `Final`.
- PEP 612: `ParamSpec`.
- PEP 647 / 742: `TypeGuard` / `TypeIs`.
- PEP 655 / 705: `Required` and `NotRequired` / `ReadOnly` for TypedDict.
- PEP 673: `Self`.
- PEP 695: `class Box[T]` and the `type` statement (3.12+).
- PEP 747: `TypeForm` (3.15).
- PEP 728 and PEP 800 are new in 3.15 (https://docs.python.org/3.15/whatsnew/3.15.html).
- The living reference is the typing spec at https://typing.python.org/en/latest/spec/index.html (linked from the typing docs).
- **(synthesis)** The `@override` decorator (checked by mypy's `explicit-override` and Pyrefly strict's `missing-override-decorator`) is the counterpart of Java's `@Override`.

## 5. Style guides

**PEP 8** (Active; last modified 2025-04-04; https://peps.python.org/pep-0008/)
- Covers code layout, string quotes, whitespace, trailing commas, comments and docstrings, naming conventions, and programming recommendations including annotations.
- Line length: 79 characters for code and 72 for comments and docstrings. Teams may agree on up to 99 for code.
- Naming: `CapWords` for classes, `lower_with_underscores` for functions and variables, `UPPER_CASE` for constants, an `Error` suffix on exception names, and a leading `_` for non-public names.
- "A Foolish Consistency ...": consistency within a module beats consistency within a project, which beats consistency with PEP 8.
- Annotations should use PEP 484 syntax; type checkers are separate, optional tools.
- Enforcement: Ruff `E`/`W` (pycodestyle) and `N` (pep8-naming) (https://docs.astral.sh/ruff/rules/). The formatter's 88 default differs from PEP 8's 79 (https://docs.astral.sh/ruff/settings/).

**PEP 257** (Active, Informational; last modified 2024-04-17; https://peps.python.org/pep-0257/)
- Use `"""triple double quotes"""`.
- One-line docstrings are a period-ended command phrase ("Return the ..."); multi-line docstrings have a summary line, a blank line, then detail.
- Docstrings belong on modules, exported functions and classes, and public methods.
- It describes itself as "conventions, not laws or syntax" and names no enforcement tool. Ruff's `D` rules (pydocstyle) enforce it (https://docs.astral.sh/ruff/rules/).

**Google Python Style Guide** (https://google.github.io/styleguide/pyguide.html; source last exported 2026-12-03 per https://github.com/google/styleguide/commits/gh-pages/pyguide.md)
- Tooling:
  - "Run `pylint` over your code using this pylintrc."
  - "Many teams use the Black or Pyink auto-formatter."
  - "Type-check the code at build time with a type checking tool like pyrefly." This text replaced **pytype** in the 2026-10-26 export; revisions up to 2026-10-23 named pytype (raw `pyguide.md` at each commit in https://github.com/google/styleguide).
- Additions beyond PEP 8:
  - 80-character lines and 4-space indentation.
  - **Import modules, not names**: `typing`, `collections.abc` and `typing_extensions` are exceptions. No relative imports.
  - No bare `except:`; no `assert` for preconditions.
  - No mutable default arguments; avoid mutable global state.
  - Comprehensions only for simple cases.
  - Logic goes in `main()` behind `if __name__ == '__main__':`.
  - Consider splitting functions longer than about 40 lines.
  - Docstrings use `Args:`, `Returns:` / `Yields:`, `Raises:` and `Attributes:` sections.
  - Annotations are not required everywhere, but "When adding or modifying public APIs, include type annotations and enable type-checking in the build system".
- **pytype is no longer maintained.** Its README says "The last supported Python version for Pytype will be 3.12". The repo was archived on 2026-09-03 (https://github.com/google/pytype). Its last PyPI release is 2024.10.11.
- **(synthesis)** Ruff covers most of the guide: `D` with `convention = "google"`, `TID252` / `ban-relative-imports = "all"` for no relative imports, `B006` for mutable defaults, `E722` for bare except, and `PLR0915` / `C90` for size limits. Add pylint only if you want the guide's exact pylintrc.

## 6. Testing

**pytest** (9.2.0)
- 9.0.0 was released 2025-11-05 (https://docs.pytest.org/en/stable/changelog.html):
  - Native TOML config: `[tool.pytest]` in `pyproject.toml`, or a `pytest.toml` file.
  - `strict = true`, which turns on `strict_config`, `strict_markers`, `strict_parametrization_ids` and `strict_xfail`.
  - Experimental subtests.
  - Python 3.9 dropped.
- 9.1.0 (2026-06-13) added official 3.15 support. 9.2.0 (2026-10-27) made some `parametrize()` arguments keyword-only, and `strict_markers` now also validates `-m` expressions (same source).
- Configuration (https://docs.pytest.org/en/stable/reference/customize.html):
  - Use `[tool.pytest]` with native types, e.g. `minversion = "9.0"`, `addopts = ["-ra", "-q"]`, `testpaths = ["tests"]`.
  - The older `[tool.pytest.ini_options]` takes strings.
  - A `pytest.toml` takes precedence even when empty, and config files are never merged.
- Layout guidance (https://docs.pytest.org/en/stable/explanation/goodpractices.html):
  - Tests outside the package in `tests/`, with the src layout "strongly" recommended.
  - `--import-mode=importlib` is recommended for new projects; the default `prepend` mode requires unique test file names.
  - Without an editable install, set `pythonpath = ["src"]`.
  - Put pytest in a `dev` dependency group.

Example:

```toml
[tool.pytest]
minversion = "9.0"
strict = true
testpaths = ["tests"]
addopts = ["-ra", "--import-mode=importlib"]
```

**Coverage**
- coverage.py 7.18 (https://coverage.readthedocs.io/en/latest/config.html):
  - Configure it under `[tool.coverage.run]` (`branch`, `source`, `patch`) and `[tool.coverage.report]` (`fail_under`, `show_missing`, `skip_covered`, `exclude_also`).
  - **`branch` defaults to False**, so turn it on.
  - The measurement core defaults to `sysmon` on Python 3.14+. sysmon does not support branch coverage on 3.12 and 3.13, where `ctrace` remains the default.
- pytest-cov 7.1 (https://github.com/pytest-dev/pytest-cov):
  - Adds `.coverage` erasing and combining, xdist support and per-test contexts (`--cov-context=test`).
  - Notes that `coverage run -m pytest` puts the current directory on `sys.path` while `pytest --cov` does not.
  - Since 7.0, subprocess coverage uses coverage's `patch` option instead of a `.pth` file.
- **(synthesis)** For a small CLI, `pytest --cov --cov-branch` (or `branch = true` in config) plus `fail_under` is enough. Plain `coverage run -m pytest` also works without the plugin.

## 7. Architecture enforcement (the ArchUnit equivalent)

**import-linter** (2.17, 2026-11-18)
- What it does: it builds an import graph (via Grimp) and checks it against "contracts". It reads its config from `setup.cfg`, `.importlinter` or `pyproject.toml` (https://github.com/import-linter/import-linter/blob/main/docs/get_started/configure.md).
- TOML config:

  ```toml
  [tool.importlinter]
  root_package = "myapp"
  exclude_type_checking_imports = true   # optional

  [[tool.importlinter.contracts]]
  name = "Hexagonal layers"
  type = "layers"
  layers = ["myapp.cli", "myapp.adapters", "myapp.application", "myapp.domain"]

  [[tool.importlinter.contracts]]
  name = "Domain has no I/O libraries"
  type = "forbidden"
  source_modules = ["myapp.domain"]
  forbidden_modules = ["requests", "httpx"]
  ```

  - The root package "must be importable": install it, for example as an editable install (same source).
  - Forbidding external packages needs `include_external_packages = true` (same source).
  - Package names in the example are illustrative.
- Contract types (https://github.com/import-linter/import-linter/tree/main/docs/contract_types):
  - `layers`: higher layers may import lower ones, not the reverse. Options include `containers`, siblings marked independent with `|` or `:`, `exhaustive` and `ignore_imports`.
  - `forbidden`: options `source_modules`, `forbidden_modules`, `allow_indirect_imports` and `as_packages`. Indirect imports are checked by default.
  - `independence`: no imports in any direction, even indirectly.
  - `protected`: modules may be imported only by an allow-list, via `allowed_importers`.
  - `acyclic_siblings`: no cycles between siblings.
  - `private_modules`: new in 2.17.
  - Custom contract types are also supported.
- Run it with `lint-imports` (or `import-linter lint`). There is also an `import-linter explore` UI (via the `ui` extra) and `drawgraph`, added in 2.10-2.11 (https://github.com/import-linter/import-linter/blob/main/docs/release_notes.md).
- Maintenance:
  - Active: 2.12 through 2.17 shipped between June and November 2026, and the last commit was 2026-11-27 (GitHub API).
  - 2.17 moved the repo from `seddonym/` to the `import-linter` GitHub organization.
  - 2.16 dropped Python 3.10 and officially supports 3.15 and free-threaded Python (same release notes).
  - The repo is not archived, has about 1.3k stars, and uses the BSD-2-Clause license (https://github.com/import-linter/import-linter).
- It ships a pre-commit hook (`id: import-linter`, `language: system`, `pass_filenames: false`). Because it uses the system virtualenv, the package must be installed there (https://github.com/import-linter/import-linter/blob/main/.pre-commit-hooks.yaml; the 2.4 release note says the hook uses the system virtualenv).

**Ruff's lighter alternatives** (https://docs.astral.sh/ruff/settings/, https://docs.astral.sh/ruff/rules/banned-api/)
- `TID251` banned-api: `lint.flake8-tidy-imports.banned-api` lists banned modules or members with a message. It is a restriction rule and is "only meant to flag accidental uses".
- `TID252` with `ban-relative-imports = "all" | "parents"`.
- `TID253` `banned-module-level-imports`: modules that must be imported lazily.
- `TID254` / `TID255` (lazy-import checks) stabilized in 0.17.0 (https://github.com/astral-sh/ruff/blob/main/CHANGELOG.md).
- Combine these with `per-file-ignores` globs to scope rules per directory (https://docs.astral.sh/ruff/configuration/).
- **(synthesis)** Use Ruff bans for "module X must never import library Y", and import-linter for real layer, cycle and independence rules. Ruff has no graph or transitive analysis.

## 8. Git hooks and CI

**pre-commit** (4.7.0, 2026-10-12; requires Python >=3.11 per PyPI)
- Commands (https://pre-commit.com/):
  - `pip install pre-commit`, then `pre-commit install`, which "should always be the first thing you do" after cloning.
  - `pre-commit run --all-files` and `pre-commit autoupdate`. `rev` must be an immutable tag or SHA.
- CI (same source): add `pre-commit run --all-files`, or `--from-ref origin/HEAD --to-ref HEAD`, and cache `~/.cache/pre-commit`. pre-commit.ci needs no extra config.
- `language: unsupported` / `unsupported_script` were added in 4.4.0 as aliases for `system` / `script`, which "will eventually be deprecated" (https://github.com/pre-commit/pre-commit/blob/main/CHANGELOG.md).

**Tool hooks**

```yaml
repos:
  - repo: https://github.com/astral-sh/ruff-pre-commit
    rev: v0.17.6
    hooks:
      - id: ruff-check
        args: [--fix]      # must run before ruff-format when fixing
      - id: ruff-format
  - repo: https://github.com/astral-sh/ty-pre-commit
    rev: v1.2.0
    hooks:
      - id: ty
  - repo: https://github.com/astral-sh/uv-pre-commit
    rev: 0.13.13
    hooks:
      - id: uv-lock
  - repo: https://github.com/import-linter/import-linter
    rev: v2.17       # tag format checked via the GitHub tags API
    hooks:
      - id: import-linter
```

- Ruff: the docs give the hooks and "Ruff's lint hook should be placed *before* Ruff's formatter hook" when using `--fix` (https://docs.astral.sh/ruff/integrations/).
- ty:
  - The hook resolves the project's own `pyproject.toml` dependencies, so you don't duplicate them in `additional_dependencies` (which "will not be resolvable").
  - It runs uv's **preview** `uv check` command, and may create or update `uv.lock` and `.venv` unless you pass `args: [--isolated]` (https://github.com/astral-sh/ty-pre-commit).
- mypy: `pre-commit/mirrors-mypy` runs in an **isolated** virtualenv without your dependencies, with `--ignore-missing-imports` by default. Typed dependencies must be added to `additional_dependencies` (https://github.com/pre-commit/mirrors-mypy). **(synthesis)** For mypy, a `repo: local` hook with `language: system` (`uv run mypy`) avoids duplicating dependencies.
- uv: `uv-lock` keeps `uv.lock` in sync; `uv-export` keeps `requirements.txt` in sync (https://docs.astral.sh/uv/guides/integration/pre-commit/).

**What the docs say to run in CI**
- uv (https://docs.astral.sh/uv/guides/integration/github/):
  - `astral-sh/setup-uv` (with `enable-cache: true`), then `uv sync --locked --all-extras --dev` (`--locked` fails on a stale lock), then `uv run pytest tests`.
- Ruff: `ruff check --output-format=github .` for inline annotations, or `astral-sh/ruff-action@v3` (https://docs.astral.sh/ruff/integrations/). Since 0.16, `ruff format --check` also supports `--output-format github` (https://github.com/astral-sh/ruff/blob/main/changelogs/0.16.x.md).
- mypy: run it in CI "as soon as possible", pinned to the same version as development (https://mypy.readthedocs.io/en/stable/existing_code.html).
- ty: `terminal.output-format = "github"` or `"gitlab"`; warnings fail the run by default (https://docs.astral.sh/ty/reference/configuration/).
- pre-commit: `pre-commit run --all-files` (https://pre-commit.com/).
- **(synthesis)** CI order for a small CLI: `uv sync --locked`, then `ruff format --check`, `ruff check`, the type checker, `lint-imports`, and finally `pytest --cov` with `fail_under`.

---

## Changed recently / watch out

- **Ruff 0.16.0 (2026-07-23) expanded the default rule set from 59 to 413 rules** and removed 18 E/F rules from the defaults. Upgrading an old project can surface hundreds of new findings, and copied `select = ["E4","E7","E9","F"]` snippets from older docs no longer match the defaults (https://github.com/astral-sh/ruff/blob/main/changelogs/0.16.x.md).
- **Ruff 0.17.0 (2026-10-09)** changed `target-version` to default to py311, removed `ruff-lsp`, and changed how line length treats trailing pragma comments, which may reformat imports (https://github.com/astral-sh/ruff/blob/main/CHANGELOG.md).
- **ty 1.0 went stable on 2026-12-01**, five days before this research. Minor releases may add new errors, so pin it (https://github.com/astral-sh/ty/blob/main/CHANGELOG.md).
- **mypy 2.0 (2026-05-06)** changed defaults (`local_partial_types`, `strict_bytes`, new `--allow-redefinition`), and **2.4** made the native parser the default (https://mypy.readthedocs.io/en/stable/changelog.html).
- **pytype is dead.** It was archived 2026-09-03 with 3.12 as its last Python, and Google's style guide switched its type-checker example to Pyrefly on 2026-10-26 (https://github.com/google/pytype, https://github.com/google/styleguide/commits/gh-pages/pyguide.md).
- **Python 3.10 reached EOL on 2026-10-01; 3.13 is now security-only.** Black 26.12, import-linter 2.16 and coverage 7.18 have already dropped 3.10 (https://devguide.python.org/versions/, Black changelog, import-linter release notes, PyPI).
- **pytest 9** added native `[tool.pytest]` TOML and `strict = true`. Old `[tool.pytest.ini_options]` still works, but a `pytest.toml` file silently overrides `pyproject.toml` (https://docs.pytest.org/en/stable/reference/customize.html).
- **uv init now creates a src layout with a build system for apps** (since v0.12). Older uv tutorials show a flat `main.py` (https://docs.astral.sh/uv/concepts/projects/init/).
- **pip's `pylock.toml` install support is experimental** (26.1+). PyPA's tool-recommendations page has not caught up: it doesn't mention uv or pylock (https://pip.pypa.io/en/stable/news/, https://packaging.python.org/en/latest/guides/tool-recommendations/).
- **Python 3.15's PEP 810 `lazy import`** is new syntax. Ruff's TID254 and TID255 lint it, and older tools will fail to parse it (https://docs.python.org/3.15/whatsnew/3.15.html, Ruff 0.17.0 changelog).
- **coverage `sysmon` core** is the default on 3.14+, but on 3.12 and 3.13 it cannot measure branches (https://coverage.readthedocs.io/en/latest/config.html).
- **pre-commit `language: system` is being renamed** to `unsupported`; the deprecation is announced but not applied yet (https://github.com/pre-commit/pre-commit/blob/main/CHANGELOG.md).
- **The ty pre-commit hook depends on uv's preview `uv check`** (https://github.com/astral-sh/ty-pre-commit).

## Open questions / could not verify

- **ty conformance and speed claims** (95% conformance, "fastest on 16 of 18" benchmarks) come from Astral's own changelog. I did not read the typing conformance results published by the typing council.
- **Pyrefly maturity label:** its docs give no "beta" or "stable" label. The 1.0.0 date (2026-05-12) comes from PyPI upload time; I could not read the GitHub release notes for 1.0.0.
- **Pyright's activity:** no release since 2026-09-09. I found no statement on its future direction.
- **ty's default rule severities:** the rules overview page doesn't list which rules are off by default. I didn't read the per-rule reference.
- **Ruff stable-mode default categories:** the linter page describes default categories only for preview mode. The default list comes from the Default Rules page and the changelog.
- **Black release dates:** the changelog has no dates. Dates come from PyPI upload times.
- **mypy 2.x release dates** come from PyPI, not the changelog.
- **PyPA pages** (tool recommendations, src vs flat, writing pyproject.toml) show no last-updated date.
- **`uv check`** did not appear in the uv CLI reference I grepped. Only the ty-pre-commit README describes it, as preview.
- **pytest `strict` option exact semantics** come from the 9.0.0 changelog. I did not read the full options reference page.
- **Google style guide** has no version on the page. The revision date and the pytype-to-Pyrefly switch come from the GitHub commit history of `pyguide.md`.

## Sources consulted (all accessed 2026-12-06)

Python versions
- https://devguide.python.org/versions/
- https://www.python.org/downloads/
- https://peps.python.org/pep-0790/ (last modified 2026-11-18)
- https://peps.python.org/pep-0745/
- https://docs.python.org/3.15/whatsnew/3.15.html
- https://docs.python.org/3/library/typing.html (3.15.2 docs)

Packaging / environments
- https://packaging.python.org/en/latest/discussions/src-layout-vs-flat-layout/
- https://packaging.python.org/en/latest/tutorials/packaging-projects/
- https://packaging.python.org/en/latest/guides/tool-recommendations/
- https://packaging.python.org/en/latest/guides/writing-pyproject-toml/
- https://packaging.python.org/en/latest/tutorials/managing-dependencies/
- https://packaging.python.org/en/latest/specifications/pylock-toml/
- https://peps.python.org/pep-0751/
- https://peps.python.org/pep-0735/
- https://pip.pypa.io/en/stable/news/ (pip 26.3)
- https://docs.astral.sh/uv/concepts/projects/init/ and raw https://github.com/astral-sh/uv/blob/main/docs/concepts/projects/init.md
- https://docs.astral.sh/uv/concepts/projects/dependencies/
- https://docs.astral.sh/uv/concepts/projects/export/
- https://github.com/astral-sh/uv/blob/main/docs/concepts/projects/sync.md
- https://github.com/astral-sh/uv/blob/main/docs/pip/compile.md
- https://docs.astral.sh/uv/concepts/build-backend/
- https://docs.astral.sh/uv/guides/integration/github/
- https://docs.astral.sh/uv/guides/integration/pre-commit/

Linting / formatting
- https://docs.astral.sh/ruff/linter/
- https://docs.astral.sh/ruff/default-rules/
- https://docs.astral.sh/ruff/rules/
- https://docs.astral.sh/ruff/rules/banned-api/
- https://docs.astral.sh/ruff/settings/
- https://docs.astral.sh/ruff/configuration/
- https://docs.astral.sh/ruff/formatter/
- https://docs.astral.sh/ruff/formatter/black/
- https://docs.astral.sh/ruff/faq/
- https://docs.astral.sh/ruff/integrations/
- https://github.com/astral-sh/ruff/releases
- https://github.com/astral-sh/ruff/blob/main/CHANGELOG.md
- https://github.com/astral-sh/ruff/blob/main/changelogs/0.16.x.md, 0.15.x.md
- https://black.readthedocs.io/en/stable/change_log.html

Type checking
- https://mypy.readthedocs.io/en/stable/command_line.html (mypy 2.4.1)
- https://mypy.readthedocs.io/en/stable/config_file.html
- https://mypy.readthedocs.io/en/stable/error_code_list2.html
- https://mypy.readthedocs.io/en/stable/existing_code.html
- https://mypy.readthedocs.io/en/stable/changelog.html
- https://github.com/microsoft/pyright/releases
- https://github.com/microsoft/pyright/blob/main/docs/configuration.md
- https://github.com/microsoft/pyright/blob/main/docs/comments.md
- https://docs.astral.sh/ty/
- https://docs.astral.sh/ty/reference/configuration/
- https://docs.astral.sh/ty/rules/
- https://github.com/astral-sh/ty/blob/main/CHANGELOG.md
- https://pyrefly.org/en/docs/ (1.5.2 docs)
- https://pyrefly.org/en/docs/configuration/
- https://pyrefly.org/en/docs/pyrefly-faq/
- https://github.com/facebook/pyrefly/releases
- https://typing.python.org/en/latest/spec/index.html (linked, not read in full)

Style guides
- https://peps.python.org/pep-0008/ (last modified 2025-04-04)
- https://peps.python.org/pep-0257/ (last modified 2024-04-17)
- https://google.github.io/styleguide/pyguide.html
- https://github.com/google/styleguide/commits/gh-pages/pyguide.md and raw `pyguide.md` at commits from 2025-06 to 2026-12-03
- https://github.com/google/pytype

Testing
- https://docs.pytest.org/en/stable/explanation/goodpractices.html
- https://docs.pytest.org/en/stable/reference/customize.html
- https://docs.pytest.org/en/stable/changelog.html
- https://coverage.readthedocs.io/en/latest/config.html
- https://github.com/pytest-dev/pytest-cov (README.rst, CHANGELOG.rst)
- https://pytest-cov.readthedocs.io/en/latest/

Architecture
- https://import-linter.readthedocs.io/en/stable/
- https://github.com/import-linter/import-linter (README, docs/get_started/configure.md, docs/contract_types/*.md, docs/release_notes.md, .pre-commit-hooks.yaml)
- GitHub API: `https://api.github.com/repos/import-linter/import-linter` and `/commits`

Hooks / CI
- https://pre-commit.com/
- https://github.com/pre-commit/pre-commit/blob/main/CHANGELOG.md
- https://github.com/pre-commit/mirrors-mypy
- https://github.com/astral-sh/ty-pre-commit

Package metadata (versions, `requires_python`, classifiers, upload dates)
- `https://pypi.org/pypi/<package>/json` and `/<package>/<version>/json` for: uv, uv-build, ruff, ty, mypy, pyright, pyrefly, pytest, pytest-cov, coverage, import-linter, pre-commit, black, pip, hatchling, setuptools, pylint, pytype, basedpyright, tach, flake8, isort
- `https://registry.npmjs.org/pyright` (Pyright 1.1.414 publish time)
