# Númenor v1: adopt a coding standard in a Python project, and hold it

**Status:** ready-for-planner

## Problem Statement

A developer keeps several projects, written partly by hand and partly by AI agents running unattended (through Isengard). Each project has its own ad-hoc idea of quality: some have a short coding-standards page, none share lint, type or architecture rules, and nothing checks that new code follows the architecture the project meant to have. Agents follow whatever the project's guidance says, so standards that are missing, vague or different in each project produce code of uneven quality, and problems are found late, in the human's review.

Switching strict checks on in an existing project is not practical either: the existing code breaks many rules at once, and fixing it all in one change makes a change nobody can review. Writing every rule out in prose is no answer for agents, because everything they read takes room in their context window.

## Solution

Númenor is a coding-standards kit, published as one npm package with a command-line tool, `numenor`. v1 covers Python projects with the hexagonal pattern (ADR 0008).

A project adopts it once with `numenor init`. Adoption commits everything into the project (ADR 0002): a kit-owned `.numenor/` folder holding the tool presets and the kit pages, a kit-owned `numenor` dependency group in `pyproject.toml` pinning the tools, the project's own configs extending the presets, the pattern's three empty layer packages, the project's settings file, a project ADR recording the adoption, and pointers in the project's guidance. Adoption moves no existing code.

From then on one command, `npm run check` (which runs `numenor check`), runs the format check, Ruff, basedpyright, import-linter and pytest, and enforces the ratchet (ADR 0003): today's violations are recorded as baselines that can only shrink; a stale entry, a new module outside the layers, or any loosening compared with the base branch fails the check. Agents run the check because the project's guidance tells them to (ADR 0007).

The kit pages hold only what no tool can check (ADR 0006): the principles with the kit's stances, the Python page, and the hexagonal pattern page. All the kit adds to what an agent reads stays under the context budget, about 3,000 tokens per project.

`numenor upgrade` moves a project to a newer kit version, rewriting only kit-owned files and adding newly found violations to the baselines. `numenor baseline --report` shows the remaining debt; `numenor baseline --shrink` removes stale entries. Paying debt down is ordinary ticket work.

Númenor itself is TypeScript 6, laid out in the same hexagonal pattern, and checks its own code with ESLint, typescript-eslint, Prettier, dependency-cruiser and Vitest: the first draft of the future TypeScript preset.

v1 ends with Númenor 0.1.0 released, adopted in the pilot project (a Python command-line project already run through Isengard) through a reviewed pull request, and one debt-reduction ticket in the pilot run by an Isengard agent to a pull request whose check passes.

## User Stories

### Adoption

1. As a developer, I want to adopt the kit in a Python project with one command, `numenor init --python --pattern hexagonal --package <name>`, so that every project gets the same standard the same way.
2. As a developer, I want `init` to refuse to start outside a git repository or with uncommitted changes to tracked files, so that the adoption is one clean change I can review.
3. As a developer, I want `init` to stop with a clear message when uv is missing or the project's Python is older than 3.12, so that I never get a half-adopted project.
4. As a developer, I want `init` to fail with the list of required flags when one is missing, rather than prompting, so that it behaves the same for a person, an agent and CI.
5. As a developer, I want `init` to create a minimal `pyproject.toml` when the project has none, and set `requires-python` to at least 3.12 when it is missing, so that a project with only scripts can adopt the kit.
6. As a developer, I want the tool versions pinned in a `numenor` dependency group that the kit owns, so that my own dependency groups are never touched.
7. As a developer, I want `init` to write the kit-owned `.numenor/` folder and make my own Ruff and basedpyright configs extend its presets, so that my overrides and the kit's rules stay apart.
8. As a developer, I want `init` to create the `core`, `adapters` and `entrypoints` packages inside my top-level package (inside `src/` if the project already uses it), so that new code has the right place to go from day one.
9. As a developer, I want `init` to record the existing violations as baselines (lint, format, types, legacy modules), so that the check passes on the day of adoption and only new code must meet the standard.
10. As a developer, I want `init` to add a `check` script to `package.json`, so that `npm run check` is the one command for people and agents.
11. As a developer, I want `init` to add a short section to the project's `CLAUDE.md` (or `AGENTS.md` if that is the file the project uses) that points to the project standards page and says to run `npm run check` before finishing and never to loosen the standard, so that agents follow the kit without any change to Isengard.
12. As a developer, I want `init` to create `docs/coding-standards.md` when it is missing, or add a link block at the top of the existing one, so that the project standards page links to the kit pages and keeps my own rules below.
13. As a developer, I want `init` to write the project's ADR, "Adopt Númenor, with the hexagonal pattern as the target layout", listing the starting baseline counts, so that the decision and its starting point are on record.
14. As a developer, I want `init` to end with a summary of what it wrote, the baseline counts and what to do next (remove rules from the standards page that repeat the kit, review, commit), so that I know how to finish the adoption.
15. As a developer, I want `init` to report tool configs it found but left alone (for example an existing mypy config), so that I can remove or keep them knowingly.

### The check

16. As a developer, I want `numenor check` to run every step and then report all failures together, with each step's exact command printed, so that one run tells an agent everything it must fix.
17. As a developer, I want the check to run the format check, Ruff, basedpyright, import-linter and pytest with the project's configs and the pinned tools, so that the result is the same on every machine and in every sandbox.
18. As a developer, I want the check to fail when `.numenor/` differs from what the pinned kit version produces for this project, so that nobody edits the kit's files to make a check pass.
19. As a developer, I want the check to fail on a stale baseline entry and print `numenor baseline --shrink` as the fix, so that a cleaned file cannot regress unnoticed.
20. As a developer, I want the check to fail when a new Python module appears outside the layers, so that new code follows the pattern.
21. As a developer, I want the check to fail when anything is looser than on the base branch (a baseline grew, a rule override was relaxed, a contract removed), so that the standard can only get stricter unless a human decides otherwise.
22. As a developer, I want the loosening comparison skipped, with a note, when the base branch has not adopted the kit yet or when I am on the base branch itself, so that the adoption branch and the base branch can still be checked.
23. As a developer, I want the check to fail with a clear message when the base branch cannot be found, so that a missing ref never silently skips the loosening guard.
24. As a developer, I want baseline growth allowed on a branch that only upgrades the kit (the kit version changed and nothing outside kit-owned files, baselines, `package.json`, `package-lock.json`, `pyproject.toml` and `uv.lock` changed), so that upgrades pass while the same growth on a feature branch fails.
25. As a developer, I want to approve a deliberate loosening with `numenor approve-loosening --reason "<why>"`, which writes an ADR listing the loosenings and a fingerprint of them, and the check to accept exactly the loosenings that an ADR added on the branch carries, so that loosening is possible but always visible and on record.

### Upgrades and debt

26. As a developer, I want `numenor upgrade` to rewrite the kit-owned files and the `numenor` dependency group for the installed kit version, run `uv lock`, and leave everything else as it is, so that an upgrade is a small change I review.
27. As a developer, I want `upgrade` to add violations that the new version finds to the baselines and list them, so that upgrading never turns the check red.
28. As a developer, I want `numenor baseline --report` to list the remaining debt per file and per kind (format, lint, types, architecture), with totals, so that I can turn it into tickets.
29. As a developer, I want `numenor baseline --shrink` to remove every stale entry from every baseline, so that recording a cleanup is one command.

### The pages

30. As an agent, I want the principles page to state the dependency rule and the kit's stances (deep modules over tiny functions, comments say why, test-first for behaviour changes through public interfaces, interfaces only for ports), so that I know the judgement calls no tool checks.
31. As an agent, I want the Python page to hold only the Python judgement rules no tool checks, so that I don't read rules the check already enforces.
32. As an agent, I want the hexagonal page to say what goes in `core`, `adapters` and `entrypoints`, how ports and adapters meet, and how to move a legacy module into the layers, so that I can place new code and pay down architecture debt.
33. As a developer, I want a test in Númenor that fails when the pages a project receives plus the guidance section exceed the context budget, so that the kit stays cheap to read.

### Númenor's own repo

34. As the maintainer, I want Númenor's own code in the hexagonal layout (`src/core`, `src/adapters`, `src/entrypoints`) with the layers enforced by dependency-cruiser, so that the kit follows its own pattern.
35. As the maintainer, I want Númenor's own `npm run check` to run `tsc --noEmit`, ESLint with typescript-eslint, a Prettier check, dependency-cruiser and Vitest, so that its config is a working first draft of the TypeScript preset.
36. As the maintainer, I want an opt-in end-to-end test that runs `init` and `check` with real uv and real tools on a throwaway Python project, skipped unless an environment variable enables it, so that the kit is proven against real tools, not only recorded output.

## Implementation Decisions

### Package and commands

- npm package `@fredericogon/numenor`, MIT, `bin: numenor`, `type: module`, `engines.node >= 22`. Projects pin it to an exact version in `devDependencies`.
- Commands: `init`, `check`, `upgrade`, `baseline --report`, `baseline --shrink`, `approve-loosening --reason`. All non-interactive. Exit code 0 on success, 1 on a failed check or refused command, with a message saying why.
- Source layout, hexagonal:
  - `src/core/`: settings, baselines (reading, diffing, stale detection), loosening detection and fingerprints, module placement, generating the kit-owned files from (kit version, project settings), the budget measure. No I/O; ports for the filesystem, git, process running and clock.
  - `src/adapters/`: filesystem, git (base-branch reads via `git show <base>:<path>`, changed-file lists via `git diff --name-only <merge-base>`), process runner (uv, tools), TOML editing.
  - `src/entrypoints/cli.ts`: argument parsing and wiring only.
- `kit/` in the package holds the source of everything written into projects: `kit/pages/principles.md`, `kit/pages/python.md`, `kit/pages/architecture/hexagonal.md`, `kit/python/ruff.toml`, `kit/python/basedpyright.toml`, `kit/python/versions.json` (pinned tool versions), and the guidance and standards-page snippets.

### Files in an adopted project

| File | Owner | Content |
|---|---|---|
| `.numenor/` | kit | `ruff.toml`, `basedpyright.toml`, `importlinter.toml` (generated from the settings), `pages/` with the pages for this project's language and pattern, a `README.md` saying the folder is managed by Númenor and must not be edited |
| `pyproject.toml` `[dependency-groups] numenor` | kit | exact pins of ruff, basedpyright, import-linter, pytest, pytest-cov |
| `numenor.json` | project | `{ "version": 1, "language": "python", "pattern": "hexagonal", "package": "<name>", "packageRoot": "." or "src", "baseBranch": "main", "legacyModules": [...] }` |
| Ruff config (existing `ruff.toml`/`.ruff.toml`, else `[tool.ruff]` in `pyproject.toml`) | project | `extend = ".numenor/ruff.toml"`; baseline as `lint.extend-per-file-ignores` (file → rule codes) and `format.exclude` (files not yet formatted) |
| `[tool.basedpyright]` in `pyproject.toml` (or the existing basedpyright/pyright config file) | project | `extends = ".numenor/basedpyright.toml"` |
| `.basedpyright/baseline.json` | project | basedpyright's own baseline file |
| `package.json` `scripts.check` | project | `numenor check` |
| `docs/coding-standards.md` | project | link block to `.numenor/pages/`, then the project's own rules and lessons |
| `CLAUDE.md` or `AGENTS.md` | project | a section "Coding standards" (pointer, run the check, never loosen) |
| `docs/adr/NNNN-adopt-numenor.md` | project | the adoption ADR with baseline counts |

`.numenor/` is a pure function of the kit version and `numenor.json`: the integrity check regenerates it and compares byte for byte. Legacy modules are therefore listed in `numenor.json`, and the generated import-linter config reflects them.

### Presets

- **Ruff**: Ruff's default rule set, plus `ANN`, `TID` (`ban-relative-imports = "all"`), `C90`, `PLR0912`, `PLR0913`, `PLR0915`, `FBT001`, `ERA001`, with `pydocstyle.convention = "google"`; generous thresholds: `max-complexity = 12`, `max-args = 6`, `max-branches = 15`, `max-statements = 60`; the rules that conflict with the formatter are ignored (see `docs/research/python-standards.md` §3); tests may use `assert` (`S101` ignored under `tests/`). Line length 100.
- **basedpyright**: `typeCheckingMode = "strict"`.
- **import-linter** (run as `lint-imports --config .numenor/importlinter.toml`): a `layers` contract `entrypoints` → `adapters` → `core` within `<package>`; a `forbidden` contract: `core` may not import legacy modules, nor `subprocess`, `socket`, `http`, `urllib`, `requests`, `httpx`, `aiohttp`; and `adapters` may not import `entrypoints`.
- **pytest**: run by the check as `pytest -o strict=true --import-mode=importlib -ra --cov --cov-branch`, alongside the project's own pytest config (no kit pytest config file). Coverage is reported, with no threshold in v1.
- Tool versions: the newest releases when the preset ticket is built, pinned exactly in `kit/python/versions.json`.

### The ratchet

- **Lint**: `init`, and `upgrade`, run Ruff with the per-file ignores emptied (`--config "lint.extend-per-file-ignores = {}"`) and write each (file, rule) violation into the baseline. Stale: a (file, rule) entry with no violation in that same run.
- **Format**: files `ruff format --check` would change go into `format.exclude`. Stale: an excluded file that is already formatted.
- **Types**: `basedpyright --writebaseline` at `init` and `upgrade`. Stale: a baseline entry with no matching error in a run's JSON output (`--outputjson`) with the baseline ignored.
- **Architecture**: legacy modules are every Python module or package that exists at `init` outside `<package>/{core,adapters,entrypoints}`, excluding `tests/`, `.venv/`, `.numenor/` and the `<package>/__init__.py` and `__main__.py`. New module outside the layers: one not in `legacyModules`. Stale: a listed module that no longer exists.
- **Loosening**, compared with the base branch (merge-base of `HEAD` and `baseBranch`): any baseline gaining a (file, rule) entry, a file, or a legacy module; the project's Ruff or basedpyright config gaining an `ignore`, `extend-ignore`, `per-file-ignores` or lowered rule severity, or dropping `extend`/`extends`; `numenor.json` changing `pattern` or `package`. Its fingerprint is a hash of the sorted list of loosenings. `approve-loosening` writes `docs/adr/NNNN-loosen-<slug>.md` with the reason, the list and a line `Númenor-loosening: <fingerprint>`; the check accepts the loosenings when an ADR added on the branch carries the matching fingerprint.
- **Upgrade-only branch**: the pinned kit version differs from the base branch and every changed file is kit-owned, a baseline, `package.json`, `package-lock.json`, `pyproject.toml` or `uv.lock`. On such a branch baseline growth is not a loosening.

### Pages and budget

- Pages are written from `docs/research/` and cite it; they link to the `codebase-design` and `domain-modeling` skills rather than repeat them. The principles page states the dependency rule and the four stances of ADR 0006.
- Budget: the pages a project receives plus the guidance section, measured as characters divided by 4, at most 3,000. The test computes it for every (language, pattern) pair the kit ships.

## Testing Decisions

- Test behaviour through the command-line entry and the core's public interface, never internal helpers. Vitest.
- **Core logic** (baseline diffing, stale detection, loosening detection and fingerprints, upgrade-only detection, module placement, file generation, budget): tested through the core's interface with in-memory fakes for the ports.
- **Tool output parsing**: fixtures are **real output** captured by running the pinned tools on small fixture Python projects under `test/fixtures/`, never hand-written output. Each fixture records the tool version and the command that produced it, so it can be regenerated when versions change.
- **Commands end to end** (`init`, `check`, `upgrade`, `baseline`, `approve-loosening`): run against throwaway git repositories made per test in a temporary folder, with the process-runner port replaced by one that replays captured tool output.
- **Opt-in real end-to-end test**: with `NUMENOR_E2E=1`, run `init` then `check` with real uv and the pinned tools on a throwaway Python project containing violations; assert that the check passes after `init`, fails after adding a violation in new code, fails after growing a baseline on a feature branch, and passes after `approve-loosening`.
- **Budget**: a plain test over the shipped pages (story 33).
- **Checked by eye**: the pages' wording, and the adoption in the pilot project.

## Out of Scope

- `init --typescript` and a published TypeScript preset (Númenor's own config is only its first draft).
- Patterns other than hexagonal (the light pattern, front-end feature folders).
- Git hooks, pre-commit and CI templates.
- A coverage threshold or coverage ratchet.
- Moving existing code: no `src/` migration and no moving legacy modules into the layers during adoption.
- Writing tickets from the debt report.
- Isengard running the check before opening a pull request (palantir idea #111), and Palantír showing debt (palantir idea #112).
- JavaScript, Java and other stacks.
- Interactive prompts in any command.

## Release and upgrades

1. Before the first ticket runs, a human installs a pinned Isengard in this repo and sets up its config, the same way as in other projects.
2. Númenor 0.1.0 is published from the maintainer's terminal (npm 2FA), the same way as Isengard.
3. The pilot project adopts it on a branch `numenor-0.1.0`: `npm install -D --save-exact @fredericogon/numenor@0.1.0`, `npx --no numenor init --python --pattern hexagonal --package <name>`, then the standards page is trimmed of rules that repeat the kit, and it goes through a pull request the maintainer reviews and merges.
4. Trial: one small debt-reduction ticket in the pilot project (for example, clean one file's lint entries or move one legacy module into the layers) is run by Isengard; its pull request must pass `npm run check`, with the baseline shrunk.
5. Later kit versions reach a project only through `numenor upgrade` on an upgrade-only branch and a reviewed pull request.

## Further Notes

- Decisions and vocabulary: `CONTEXT.md` and `docs/adr/0001`–`0008`.
- Research behind the tool choices: `docs/research/`.
- This repo is public: tickets, fixtures and examples use generic names (`myapp`), never the pilot project's name.
