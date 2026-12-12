# 04: `numenor check` runs the tools and guards `.numenor/`

**What to build:** `numenor check` in an adopted project (spec, "Presets", "Testing Decisions"; stories 16–18; ADR 0007). It runs, through `uv run --group numenor`: `ruff format --check`, `ruff check`, `basedpyright`, `lint-imports --config .numenor/importlinter.toml`, and `pytest -o strict=true --import-mode=importlib -ra --cov --cov-branch`. It prints each exact command before running it, runs every step even after a failure, then prints a summary of passed and failed steps and exits 1 if any failed. Before the tools, it regenerates `.numenor/` from the installed kit version and `numenor.json` and fails if any file differs, naming the files.

This ticket also sets up the real-output fixtures: small Python projects under `test/fixtures/`, and a script (`npm run fixtures`) that runs the pinned tools on them and stores each output with the tool version and command that produced it. Parsing is tested against those captured files, never against hand-written output.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] On a project adopted by `init` with clean code, `check` passes and prints the five commands
- [ ] A lint error, a type error and a failing test all show up in one run's summary
- [ ] Editing any file in `.numenor/` fails the check, naming the file
- [ ] Fixture outputs are produced by `npm run fixtures` with real tools, and record version and command
- [ ] Commands are tested end to end with the process runner replaying the captured output
