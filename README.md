# Númenor

The standard others are measured against: a coding-standards kit for TypeScript and Python projects, so code quality, architecture and standards are held the same way in every project, whoever writes the code (a person or an AI agent).

A project adopts Númenor once. Everything the kit brings is committed into the project, so every clone, branch and agent sandbox has it:

- **Checks** a tool enforces: formatting, lint, strict type checking, architecture (import) rules and tests, all run by one command, `numenor check`.
- **Short written standards** for the judgement calls no tool can make: the principles, the language's rules, and the project's chosen architecture pattern.
- **A ratchet** for existing code: today's violations are recorded as a baseline that can only shrink, so new code meets the standard from day one.

Status: being designed. See `CONTEXT.md`, `docs/adr/` and `.scratch/`.

## Developing Númenor

Númenor is TypeScript 6.0 on Node 22 or later, laid out in the hexagonal pattern: `src/core/` (no I/O), `src/adapters/` (filesystem, git, processes) and `src/entrypoints/cli.ts` (argument parsing and wiring). dependency-cruiser enforces the layers.

- `npm install`, then `npm run check` before finishing. It runs `tsc --noEmit`, ESLint with typescript-eslint (type-checked configs), a Prettier check, dependency-cruiser and Vitest.
- `NUMENOR_E2E=1 npm test` also runs the end-to-end test (`test/e2e.test.ts`): real uv and the pinned tools on a throwaway Python project in a temporary git repository (`init`, `check`, a new violation, a grown baseline, `approve-loosening`). It needs `uv` and network access for the first downloads, and takes a minute or more. Without the variable the test is skipped, so `npm run check` stays fast.
- `npm run build` compiles to `dist/`, which the `numenor` binary runs.

## License

MIT
