# 04: `numenor check` runs the tools and guards `.numenor/`

**What to build:** `numenor check` in an adopted project (spec, "Presets", "Testing Decisions"; stories 16–18; ADR 0007). It runs, through `uv run --group numenor`: `ruff format --check`, `ruff check`, `basedpyright`, `lint-imports --config .numenor/importlinter.toml`, and `pytest -o strict=true --import-mode=importlib -ra --cov --cov-branch`. It prints each exact command before running it, runs every step even after a failure, then prints a summary of passed and failed steps and exits 1 if any failed. Before the tools, it regenerates `.numenor/` from the installed kit version and `numenor.json` and fails if any file differs, naming the files.

This ticket also sets up the real-output fixtures: small Python projects under `test/fixtures/`, and a script (`npm run fixtures`) that runs the pinned tools on them and stores each output with the tool version and command that produced it. Parsing is tested against those captured files, never against hand-written output.

**Blocked by:** 03

**Status:** done

- [x] On a project adopted by `init` with clean code, `check` passes and prints the five commands
- [x] A lint error, a type error and a failing test all show up in one run's summary
- [x] Editing any file in `.numenor/` fails the check, naming the file
- [x] Fixture outputs are produced by `npm run fixtures` with real tools, and record version and command
- [x] Commands are tested end to end with the process runner replaying the captured output

## Comments

- Fixtures: `npm run fixtures` (`test/capture-fixtures.ts`) copies each project in `test/fixtures/projects/` (`clean`, `broken`) to a temp git repo, runs real `init` and `check` with real uv, and records every command the check ran with its exit code, stdout and stderr, plus each tool's `--version`, in `test/fixtures/captured/<project>.json`. The temp path is replaced by `<project>`. Tests replay these by exact command line, so the commands in the fixtures cannot drift from the ones `check` runs.
- The integrity check counts as a sixth step in the summary (`.numenor/ is up to date`); the tools still run after it fails. It compares the files the kit generates; it does not detect extra files added to `.numenor/`.
- `lint-imports --config` is deprecated in import-linter 2.17 (prints a DeprecationWarning, exit 0). The spec fixes this form, so it is kept; worth revisiting in a later preset ticket.
- Only the check's own `ruff`/`basedpyright`/etc. are replayed; baselines, loosening and module-placement steps belong to tickets 05–07.
- Review: pytest runs as `python -m pytest`, because importlib mode does not put the project root on the import path; the fixtures no longer set `pythonpath` by hand. Exit code 5 (no tests collected) counts as passed, with a note.
