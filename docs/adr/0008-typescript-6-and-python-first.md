# Python is piloted first; Númenor itself is written in TypeScript 6

typescript-eslint does not support TypeScript 7 yet (it accepts TypeScript below 6.1), and ESLint waits on it. So v1 ships the Python half (`numenor init --python`), piloted on an existing Python command-line project already run through Isengard.

Númenor's own code is TypeScript 6.0, so it can lint itself with ESLint and typescript-eslint from the start. That configuration is the first draft of the TypeScript preset; `numenor init --typescript` comes after v1, piloted on a TypeScript 7 project once the linter question is settled. For a small CLI, TypeScript 7's speed does not matter, and using the preset on itself does.

## Considered options

- **TypeScript first, with Biome or oxlint instead of typescript-eslint**: not chosen for v1; revisit when the TypeScript half is piloted.
- **Númenor on TypeScript 7 without ESLint**: rejected; the kit would not hold its own code to its standard.
- **Wait for typescript-eslint**: rejected; Python projects need nothing from it.

**Update:** the TypeScript preset requires TypeScript below 6.1 until typescript-eslint supports TypeScript 7, so the first TypeScript pilot moves to TypeScript 6.0. See ADR 0009.
