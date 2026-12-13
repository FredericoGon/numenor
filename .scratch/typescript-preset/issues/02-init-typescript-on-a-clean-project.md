# 02: `numenor init --typescript` adopts a clean TypeScript project

**What to build:** The first TypeScript tracer bullet (spec "Language seam", "`init --typescript`", "Presets"; stories 1–3; ADRs 0009, 0010). Add `"language": "typescript"` to `numenor.json` and the language seam. `init --typescript --pattern hexagonal`:

- refuses as the spec lists, including a TypeScript of 6.1 or newer (with the reason from ADR 0009);
- writes `.numenor/` from a new `kit/typescript/` (`eslint.config.js`, `tsconfig.json`, `prettier.config.js`, `dependency-cruiser.cjs` generated from `numenor.json`, `versions.json`, `README.md`), pins the tools in `devDependencies` and runs `npm install`;
- writes or extends the project's `eslint.config.js`, `tsconfig.json`, Prettier config and dependency-cruiser config, refusing an ESLint config it cannot extend;
- writes `numenor.json`, creates `src/core/`, `src/adapters/`, `src/entrypoints/`, and adds `"check": "numenor check"`.

Generating `.numenor/` is a pure function of the kit version and `numenor.json`, as for Python. Baselines, the check steps and the kit page are later tickets.

**Blocked by:** 01

**Status:** done

- [x] On a throwaway repo with a `package.json` (TypeScript 6.0) and one clean `.ts` file, `init --typescript` writes the expected files and `git status` shows only those
- [x] Each refusal gives its reason and leaves the tree unchanged; TypeScript 7 is refused with the ADR 0009 reason
- [x] An existing flat `eslint.config.js` and `tsconfig.json` are extended, keeping the project's own settings
- [x] With the real tools installed, `eslint`, `tsc --noEmit`, `prettier --check` and `depcruise` accept the written configs (checked by hand or in the opt-in e2e test)
- [x] Tested through the CLI entry against temporary git repos, with the process runner faked

## Comments

- Verified by hand with the real tools (ESLint 10.17, TypeScript 6.0.3, Prettier 3.10.2, dependency-cruiser 18.9.1) on a throwaway project: `init` with the real `npm install`, then `eslint .`, `tsc --noEmit`, `prettier --check .` and `depcruise src` all accept the written files, and `depcruise` reports a core file importing `fs` or an adapter. The opt-in e2e test (ticket 08) is not extended here.
- Decisions: `src/core/`, `src/adapters/` and `src/entrypoints/` get a `.gitkeep` so git keeps them (skipped when the folder already has files). Legacy modules are the `.ts`, `.tsx`, `.mts` and `.cts` files under `src/` (not `.d.ts`) outside the three layers.
- TypeScript version: read from `node_modules/typescript/package.json`, looking up to the repository root; when it is not installed, from the range in `package.json` (refused if it cannot be read).
- Existing configs: ESLint (`eslint.config.js` or `.mjs`, default export an array or a `tseslint.config(...)` / `defineConfig(...)` call) is extended with `...numenor`; anything else, including legacy `.eslintrc*`, is refused. `tsconfig.json` gets the kit's file last in `extends`, comments kept. A dependency-cruiser `module.exports = {...}` gets `extends`, and is refused when it already has one. A Prettier config that is not `prettier.config.js` / `.mjs` with `export default {…}` is left alone and listed in the summary (Prettier JSON/YAML configs cannot extend).
- The kit's ESLint config ignores `.numenor/` and `.dependency-cruiser.cjs`; the repo's own ESLint config ignores `kit/typescript/` (ESLint 10 would load the kit's config for those files).
- `numenor.json` for TypeScript is written the way Prettier formats it (short `legacyModules` on one line), so `prettier --check .` accepts it.
- Out of scope here, per the ticket: baselines, check steps, guidance, standards page and ADR for TypeScript. `numenor check` on a TypeScript project says it is not available yet. `init` prints that too.
