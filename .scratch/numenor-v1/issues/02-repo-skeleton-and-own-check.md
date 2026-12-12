# 02: Númenor's own skeleton and its own check

**What to build:** The npm package and its own quality setup, the first draft of the future TypeScript preset (spec, "Package and commands"; stories 34–35; ADR 0008). `package.json` for `@fredericogon/numenor` (MIT, `bin: numenor`, `type: module`, `engines.node >= 22`), TypeScript 6.0 with `strict`, the hexagonal layout `src/core/`, `src/adapters/`, `src/entrypoints/cli.ts`, and `npm run check` running `tsc --noEmit`, ESLint with typescript-eslint (type-checked configs), a Prettier check, dependency-cruiser and Vitest. dependency-cruiser enforces the layers: `core` imports neither `adapters` nor `entrypoints` nor Node's I/O modules (`fs`, `child_process`, `net`, `http`, `https`); `adapters` don't import `entrypoints`. The CLI answers `numenor --version` and `numenor --help` (listing the commands of the spec as "not yet available" until their tickets land) and exits 1 with usage on an unknown command. Add a `README.md` section on developing Númenor and the `CLAUDE.md` line "run `npm run check` before finishing".

**Blocked by:** 01

**Status:** done

- [x] `npm run check` passes and runs all five steps
- [x] A core file importing `fs` or an adapter fails dependency-cruiser (tested, then removed)
- [x] `numenor --version` prints the package version; an unknown command exits 1 with usage
- [x] TypeScript is pinned to 6.0.x; ESLint and typescript-eslint install without peer-dependency errors
- [x] The CLI is tested through its entry point

## Comments

- `npm run check` runs `typecheck`, `lint`, `format:check`, `arch` and `test` in sequence, so it stops at the first failing step (the spec's report-all-failures behaviour is for `numenor check` on Python projects).
- Prettier ignores `docs/`, `CONTEXT.md`, `.scratch/` and other non-code files so existing prose is not reformatted.
- Source files import siblings with `.ts` extensions (`rewriteRelativeImportExtensions`), so tests run the CLI entry point directly with `node src/entrypoints/cli.ts` (Node type stripping); `npm run build` emits `dist/` for the `bin`.
- The layer rules are tested in `test/layers.test.ts` by running dependency-cruiser on throwaway trees with a core file importing `fs`/`child_process`/`net`/`http`/`https` or an adapter; none of those violations is left in the repo.
- `--version` reads the version from `package.json` (currently `0.0.0`; the release ticket sets 0.1.0).
