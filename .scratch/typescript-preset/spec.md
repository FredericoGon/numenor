# Númenor 0.3.0: the TypeScript preset

**Status:** planned

## Problem Statement

Númenor only adopts Python projects (`init --python`). TypeScript projects get none of its checks, baselines or kit pages, although Númenor's own code already runs a first draft of the TypeScript preset (ESLint with typescript-eslint, Prettier, dependency-cruiser, `tsc`). The first TypeScript pilot is a command-line tool that lives in a subfolder of its repository, which Númenor does not support either.

## Solution

`numenor init --typescript --pattern hexagonal` adopts a TypeScript project, and every other command (`check`, `upgrade`, `baseline`, `approve-loosening`) works on it as on a Python project:

- **Tools** (ADR 0009): ESLint with typescript-eslint, Prettier, `tsc --noEmit`, dependency-cruiser, and the project's own `npm test`. `init` refuses a project whose TypeScript is 6.1 or newer, saying why.
- **Kit-owned files** (ADR 0002): `.numenor/` holds `eslint.config.js`, `tsconfig.json`, `prettier.config.js`, `dependency-cruiser.cjs`, `versions.json`, `README.md` and the kit pages. The tools are pinned in the project's `devDependencies` at exact versions from `versions.json`; those entries are kit-owned.
- **The project's own configs extend the kit's**: `eslint.config.js` spreads the kit's config, the kit's `.numenor/tsconfig.json` extends the project's `tsconfig.json` and only the check uses it (changed in 0.3.1, ADR 0010), the Prettier config re-exports the kit's, and dependency-cruiser's config extends the kit's.
- **Baselines** (ADR 0010): `eslint-suppressions.json` for lint, a marked list in `.prettierignore` for format, `.numenor-baseline/types.json` (error code counts per file) for types, legacy modules in `numenor.json` for architecture.
- **Loosening**: kit-owned files or entries changed, a baseline grown, a project rule override relaxed, or a suppression comment added (`// eslint-disable…`, `/* eslint-disable… */`, `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck`) in a `.ts`, `.tsx`, `.mts` or `.cts` file.
- **Pattern**: hexagonal, as for Python: `init` creates `src/core/`, `src/adapters/` and `src/entrypoints/`; existing source files outside them become legacy modules.
- **Project folder** (ADR 0011): `init` may run in a subfolder of the repository with its own `package.json`. Everything is written and checked there; git compares only that folder; the guidance pointer goes in the repository root's `CLAUDE.md` or `AGENTS.md`.
- **Kit page**: `typescript.md`, holding only what the tools do not check, within the context budget.

0.3.0 is then released, and the pilot adopts it.

## User Stories

1. As a maintainer of a TypeScript project, I want `numenor init --typescript` to adopt the kit, so that my project gets the same checks and standards as a Python one.
2. As a maintainer on TypeScript 6.1 or newer, I want `init` to refuse with the reason, so that I do not adopt a linter that cannot run.
3. As a maintainer, I want the kit's ESLint, TypeScript, Prettier and dependency-cruiser settings committed in `.numenor/` and extended by my own configs, so that each rule is visible in my repository and I can add my own.
4. As a maintainer, I want `npm run check` to run the format check, lint, type check, layer rules and my own tests, so that one command says whether a change is done.
5. As a maintainer, I want existing lint, format and type violations baselined at adoption, so that adoption changes no code and the check passes at once.
6. As a maintainer, I want stale baseline entries to fail the check, so that a fixed file cannot regress unnoticed.
7. As a maintainer, I want a new suppression comment to fail the check until I approve it, so that an agent cannot silence a violation on its own.
8. As a maintainer, I want existing files outside the layers listed as legacy modules, so that only new files must sit in a layer.
9. As a maintainer of a package in a subfolder, I want to adopt the kit in that folder, so that the rest of the repository is untouched.
10. As a maintainer, I want `numenor upgrade` to move my TypeScript project to a new kit version and baseline what the new version finds, so that upgrading never turns the check red.
11. As a maintainer, I want `numenor baseline --report` to list my TypeScript debt, so that I can write tickets to pay it down.
12. As an agent, I want a short TypeScript page with the judgement calls the tools cannot check, so that I know them without reading long standards.

## Implementation Decisions

### Language seam

- `numenor.json` gains `"language": "typescript"`. Each command picks the language's adapters (tool steps, baselines, kit files, layer rules) from it; the core logic of the ratchet, the loosening guard and the debt report is shared.
- TypeScript's `numenor.json` has no `package` or `packageRoot`; its layers are always under `src/`. Legacy modules are file paths relative to the project folder (`src/old.ts`).

### `init --typescript`

- Refuses, without writing anything: outside a git repository, with uncommitted changes to tracked files, without a `package.json` in the folder, without `typescript` in its dependencies, with a TypeScript of 6.1 or newer (reading the installed version), or with `numenor.json` already present.
- Writes `.numenor/`, the pinned `devDependencies` (eslint, @eslint/js, typescript-eslint, eslint-config-prettier, @eslint-community/eslint-plugin-eslint-comments, prettier, dependency-cruiser), runs `npm install`, and writes or extends the project's configs. An existing ESLint config that is not a flat config file it can extend is refused with the reason.
- Records the baselines (`eslint --suppress-all`, the Prettier list, the type baseline) and legacy modules, writes the guidance, the standards page and the adoption ADR, and runs the check at the end, as for Python.

### Presets

- ESLint: `@eslint/js` recommended, typescript-eslint `strictTypeChecked` and `stylisticTypeChecked` with `projectService`, `eslint-config-prettier`, and size limits as a backstop: `complexity` 12, `max-params` 6, `max-depth` 4, `max-lines-per-function` 80 (skipping blank lines and comments). `@typescript-eslint/ban-ts-comment` bans `@ts-ignore` and `@ts-nocheck` and requires a description on `@ts-expect-error`; `linterOptions.reportUnusedDisableDirectives: "error"`; `@eslint-community/eslint-comments/require-description` requires a description on disable comments.
- TypeScript: the checking options of ADR 0010 only.
- dependency-cruiser: the hexagonal layer rules as in Númenor's own `.dependency-cruiser.cjs`, generated from `numenor.json` so legacy modules are exempt.
- Prettier: the defaults, with the line width of the Python preset (100).

### Check steps (TypeScript)

`.numenor/` integrity, `prettier --check .`, `eslint .`, `tsc --noEmit` (compared with the type baseline), `depcruise src`, `npm test`, the three stale-entry checks, module placement and the loosening guard.

### Project folder

- The project folder is where `init` ran (and where `numenor.json` is). Git commands run from it; diffs for the loosening guard are limited to it, with paths relative to it.
- The guidance pointer goes in the repository root's `CLAUDE.md` or `AGENTS.md`, linking to `<folder>/docs/coding-standards.md`. This works for Python projects too.

### Version

New behaviour, so by `docs/releasing.md` this is 0.3.0.

## Testing Decisions

As before: core logic through the core's interface with in-memory fakes; commands end to end against throwaway git repositories with replayed tool output; the opt-in real end-to-end test (`NUMENOR_E2E=1`) gains a TypeScript project (in a subfolder) with real npm tools: `init`, `check`, a new violation, a grown baseline, a suppression, `approve-loosening`.

## Out of Scope

- TypeScript 7 (until typescript-eslint supports it), oxlint and Biome.
- Front-end patterns (Expo, Next.js) and monorepos with several packages.
- Choosing or configuring the project's test runner.
- Git hooks and CI templates.

## Further Notes

- This repo is public: tickets, fixtures and examples use generic names (`myapp`), never the pilot project's name.
- Facts checked on a copy of the pilot (2026-12-13): `eslint --suppress-all` recorded 863 violations in 41 files and the lint then passed; ESLint fails on its own when a suppression no longer occurs; the pilot's code passes `tsc` 6.0 with no errors.
