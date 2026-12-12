# 02: Númenor's own skeleton and its own check

**What to build:** The npm package and its own quality setup, the first draft of the future TypeScript preset (spec, "Package and commands"; stories 34–35; ADR 0008). `package.json` for `@fredericogon/numenor` (MIT, `bin: numenor`, `type: module`, `engines.node >= 22`), TypeScript 6.0 with `strict`, the hexagonal layout `src/core/`, `src/adapters/`, `src/entrypoints/cli.ts`, and `npm run check` running `tsc --noEmit`, ESLint with typescript-eslint (type-checked configs), a Prettier check, dependency-cruiser and Vitest. dependency-cruiser enforces the layers: `core` imports neither `adapters` nor `entrypoints` nor Node's I/O modules (`fs`, `child_process`, `net`, `http`, `https`); `adapters` don't import `entrypoints`. The CLI answers `numenor --version` and `numenor --help` (listing the commands of the spec as "not yet available" until their tickets land) and exits 1 with usage on an unknown command. Add a `README.md` section on developing Númenor and the `CLAUDE.md` line "run `npm run check` before finishing".

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] `npm run check` passes and runs all five steps
- [ ] A core file importing `fs` or an adapter fails dependency-cruiser (tested, then removed)
- [ ] `numenor --version` prints the package version; an unknown command exits 1 with usage
- [ ] TypeScript is pinned to 6.0.x; ESLint and typescript-eslint install without peer-dependency errors
- [ ] The CLI is tested through its entry point
