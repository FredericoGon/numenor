# Númenor

The standard others are measured against: a coding-standards kit for TypeScript and Python projects, so code quality, architecture and standards are held the same way in every project, whoever writes the code (a person or an AI agent).

A project adopts Númenor once. Everything the kit brings is committed into the project, so every clone, branch and agent sandbox has it:

- **Checks** a tool enforces: formatting, lint, strict type checking, architecture (import) rules and tests, all run by one command, `numenor check`.
- **Short written standards** for the judgement calls no tool can make: the principles, the language's rules, and the project's chosen architecture pattern.
- **A ratchet** for existing code: today's violations are recorded as a baseline that can only shrink, so new code meets the standard from day one.

Version 0.1.0 supports Python projects, with the hexagonal pattern as the target layout. TypeScript projects come later. The design lives in `CONTEXT.md` and `docs/adr/`.

## Using Númenor in a Python project

You need Node 22 or later, [uv](https://docs.astral.sh/uv/), and a git repository with a `pyproject.toml`. Start from a clean working tree on a branch of its own.

```bash
npm install -D --save-exact @fredericogon/numenor
npx --no numenor init --python --pattern hexagonal --package myapp
```

`init` writes `.numenor/` (the tool presets and the kit pages; never edit it by hand), `numenor.json`, a `numenor` dependency group in `pyproject.toml`, the `myapp/core`, `myapp/adapters` and `myapp/entrypoints` packages, the baselines for today's violations, a "Coding standards" section in `CLAUDE.md` (or `AGENTS.md`), `docs/coding-standards.md` and an adoption decision record in `docs/adr/`. It moves no existing code. Review the changes, then commit them.

Commands:

- `npm run check` (or `npx --no numenor check`): runs `ruff format --check`, `ruff check`, basedpyright, import-linter and pytest, then fails on stale baseline entries, on a new module outside the layers, and on any loosening compared with the base branch.
- `numenor baseline --report`: lists the remaining debt per file, biggest first, with totals.
- `numenor baseline --shrink`: removes baseline entries for violations that were fixed.
- `numenor approve-loosening --reason "<why>"`: records a deliberate loosening in a decision record, which the check then accepts. Only a person should run it.
- `numenor upgrade`: after installing a newer kit version, rewrites `.numenor/` and the dependency group, and adds what the new version finds to the baselines. Commit it on a branch that changes nothing else.

## Developing Númenor

Númenor is TypeScript 6.0 on Node 22 or later, laid out in the hexagonal pattern: `src/core/` (no I/O), `src/adapters/` (filesystem, git, processes) and `src/entrypoints/cli.ts` (argument parsing and wiring). dependency-cruiser enforces the layers.

- `npm install`, then `npm run check` before finishing. It runs `tsc --noEmit`, ESLint with typescript-eslint (type-checked configs), a Prettier check, dependency-cruiser and Vitest.
- `NUMENOR_E2E=1 npm test` also runs the end-to-end test (`test/e2e.test.ts`): real uv and the pinned tools on a throwaway Python project in a temporary git repository (`init`, `check`, a new violation, a grown baseline, `approve-loosening`). It needs `uv` and network access for the first downloads, and takes a minute or more. Without the variable the test is skipped, so `npm run check` stays fast.
- `npm run build` compiles to `dist/`, which the `numenor` binary runs.
- Releasing: see `docs/releasing.md`.

## License

MIT
