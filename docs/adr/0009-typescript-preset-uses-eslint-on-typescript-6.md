# The TypeScript preset uses ESLint and typescript-eslint, and requires TypeScript 6 for now

The TypeScript preset lints with ESLint and typescript-eslint (`strictTypeChecked` and `stylisticTypeChecked`, the configuration Númenor already uses on itself), formats with Prettier, checks types with `tsc --noEmit`, enforces the layers with dependency-cruiser and runs the project's own `npm test`, whatever its test runner.

typescript-eslint does not support TypeScript 7 yet: TypeScript 7.0 has no programmatic API, and typescript-eslint declares `typescript <6.1`. So the preset requires a project on TypeScript below 6.1, and `init` refuses a newer one with that reason. When typescript-eslint supports TypeScript 7, a Númenor upgrade lifts the limit.

This keeps the first pilot, a TypeScript 7 command-line tool, on TypeScript 6.0 until then. As ADR 0008 says of Númenor itself, TypeScript 7's speed does not matter for a small tool, and the linter does.

## Considered options

- **Two TypeScripts side by side** (the `typescript` package on 6 for the linter, TypeScript 7 installed under another name for the compiler): rejected. Tried on a copy of the pilot, the project's own `tsc` then ran TypeScript 6 unless every script called TypeScript 7 by its path, so Númenor would have to rewrite the project's build scripts.
- **TypeScript 6 carried inside Númenor's own package**, leaving the project on 7: rejected. Tried on a copy of the pilot, npm hoisted typescript-eslint's shared dependency `ts-api-utils` to the project, where it loaded TypeScript 7 and crashed.
- **oxlint with type-aware rules** (built on TypeScript 7): not chosen; its rule coverage is not complete, and it has no proven suppressions file for the ratchet.
- **Biome**: not chosen; its type-aware rules use its own inference rather than TypeScript.
