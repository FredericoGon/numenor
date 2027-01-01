# Númenor

The standard others are measured against: a coding-standards kit for Python, TypeScript and Java projects, so code quality, architecture and standards are held the same way in every project, whoever writes the code (a person or an AI agent).

A project adopts Númenor once. Everything the kit brings is committed into the project, so every clone, branch and agent sandbox has it:

- **Checks** a tool enforces: formatting, lint, strict type checking, architecture (import) rules and tests, all run by one command, `numenor check`.
- **Short written standards** for the judgement calls no tool can make: the principles, the language's rules, and the project's chosen architecture pattern.
- **A ratchet** for existing code: today's violations are recorded as a baseline that can only shrink, so new code meets the standard from day one.

It supports Python, TypeScript and Java (Maven) projects, with the hexagonal pattern as the target layout. A project can live in a subfolder of its repository. The design lives in `CONTEXT.md` and `docs/adr/`.

## Adopting Númenor

You need Node 22 or later and a git repository. Start from a clean working tree on a branch of its own, and run the commands in the project's folder. The install changes `package.json` and `package-lock.json`; `init` accepts that change uncommitted, and refuses any other change to a tracked file.

### In a TypeScript project

The project needs a `package.json` and TypeScript 6.0 (typescript-eslint does not support TypeScript 7 yet, ADR 0009).

```bash
npm install -D --save-exact @fredericogon/numenor
npx --no numenor init --typescript --pattern hexagonal
```

The checks are Prettier, ESLint with typescript-eslint (`strictTypeChecked` and `stylisticTypeChecked`), `tsc` with stricter options, dependency-cruiser for the layers, and the project's `npm test`. `init` pins these tools in `devDependencies` and adds a `check` script. It extends the project's own `eslint.config.js`, Prettier and dependency-cruiser configs, or creates them. The stricter type options live in `.numenor/tsconfig.json`, which extends the project's `tsconfig.json`, and only the check uses them: the project's own `tsc`, build and editor keep its settings. The layers are `src/core`, `src/adapters` and `src/entrypoints`. Today's violations go into the baselines: `eslint-suppressions.json`, a marked block in `.prettierignore`, `.numenor-baseline/types.json`, and the legacy modules in `numenor.json`.

### In a Python project

The project needs a `pyproject.toml` and [uv](https://docs.astral.sh/uv/).

```bash
npm install -D --save-exact @fredericogon/numenor
npx --no numenor init --python --pattern hexagonal --package myapp
```

The checks are `ruff format --check`, `ruff check`, basedpyright, import-linter for the layers, and pytest. `init` adds a `numenor` dependency group to `pyproject.toml` and the `myapp/core`, `myapp/adapters` and `myapp/entrypoints` packages.

### In a Java project

The project needs a single-module Maven `pom.xml`, Maven (`mvn` on the path, or the project's own `mvnw`) and JDK 21 or later to run the build. The project's own compile target can be older. JUnit Jupiter is required and may be transitive. Declare `org.jspecify:jspecify` as a direct dependency with `compile` or `provided` scope, including in Spring Boot 4 projects. If `pom.xml` lists Lombok or MapStruct's processor in `<dependencies>`, `init` requires an `<annotationProcessorPaths>` section. `init` checks these requirements and says what to change if it refuses the project.

```bash
npm install -D --save-exact @fredericogon/numenor
npx --no numenor init --java --pattern hexagonal --package com.myapp
```

A project without a `package.json` gets one from the install, and `init` adds the `check` script.

The checks are Spotless (google-java-format, AOSP style), Error Prone with NullAway during the compile, Checkstyle, ArchUnit for the layers, and the project's own tests. `init` adds them to `pom.xml` as a `numenor` profile between markers. The profile is never active by default, so the project's own `mvn package`, IDE import and CI build don't use it (ADR 0012). The check runs `mvn clean`, so it empties `target/`. The layers are the packages `com.myapp.core`, `com.myapp.adapters.<system>` and `com.myapp.entrypoints`, each marked `@NullMarked`. Today's violations go into `.numenor-baseline/format.json`, `.numenor-baseline/lint.json` and the legacy modules in `numenor.json`.

### What `init` writes

In every language, `init` writes:

- `.numenor/`: the tool presets and the kit pages. Never edit it by hand.
- `numenor.json`.
- The baselines for today's violations.
- A "Coding standards" section in `CLAUDE.md` (or `AGENTS.md`), at the repository root.
- `docs/coding-standards.md`.
- An adoption decision record in `docs/adr/`.

It moves no existing code. Its summary lists the files it created apart from the existing files it edited, and warns about any file it wrote that git ignores or that is outside the project folder. It runs the check at the end, printing the same step lines and writing the check log, and says whether it passes; when it fails, it lists the failing steps and their likely causes. If `init` stops after writing files, it prints the commands that undo it. Review the changes, then commit them.

## Commands

- `npm run check` (or `npx --no numenor check`): checks that `.numenor/` is up to date, then runs the language's tools. It fails on stale baseline entries, on a new module outside the layers, and on any loosening compared with the base branch: a grown baseline, a relaxed rule, an added ignore or suppression comment. It prints one line per step with its time (and shows the running step in a terminal), lists any failed steps at the end, and writes the full output to the check log at `node_modules/.cache/numenor/check.log` in the project's folder (replaced on each check); for a project in a subfolder of its repository, it prints the log's full path. A failing step prints the last 100 lines of its output and Númenor's explanations in full; for `tsc` and Java's baselined steps, it prints the uncovered violations instead. npm's `npm notice run` lines are left out of a failing step's printed output, but stay in the log. Pass `--verbose` (`npm run check -- --verbose`, for example in CI) to print everything as each step finishes; other options are refused (ADR 0016).
- `numenor baseline --report`: lists the remaining debt per file, biggest first, with totals.
- `numenor baseline --shrink`: removes baseline entries for violations that were fixed.
- `numenor approve-loosening --reason "<why>"`: records a deliberate loosening in a decision record, which the check then accepts. Only a person should run it.
- `numenor upgrade`: after installing a newer kit version (`npm install -D --save-exact @fredericogon/numenor@<version>`), rewrites `.numenor/` and the pinned tools, and adds what the new version finds to the baselines. It lists the kit-owned files and the baseline files it changed. Like `init`, it accepts the uncommitted install and refuses any other change to a tracked file. Commit the install and the upgrade together, on a branch that changes nothing else: on a branch that also changes other files, the check fails, names those files and asks for the upgrade to be merged first.

## Developing Númenor

Númenor is TypeScript 6.0 on Node 22 or later, laid out in the hexagonal pattern: `src/core/` (no I/O), `src/adapters/` (filesystem, git, processes) and `src/entrypoints/cli.ts` (argument parsing and wiring). dependency-cruiser enforces the layers.

- `npm install`, then `npm run check` before finishing. It runs `tsc --noEmit`, ESLint with typescript-eslint (type-checked configs), a Prettier check, dependency-cruiser and Vitest.
- `NUMENOR_E2E=1 npm test` also runs the end-to-end tests (`test/e2e.test.ts`): the real pinned tools on throwaway Python, TypeScript and Java projects in temporary git repositories (`init`, `check`, a new violation, a grown baseline, `approve-loosening`, `upgrade`). They need `uv`, Maven, JDK 21 or later and network access for the first downloads, and take a few minutes. Without the variable they are skipped, so `npm run check` stays fast.
- `npm run build` compiles to `dist/`, which the `numenor` binary runs.
- Releasing: see `docs/releasing.md`.

## License

MIT
