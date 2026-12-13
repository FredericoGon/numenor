# 02: `numenor init --typescript` adopts a clean TypeScript project

**What to build:** The first TypeScript tracer bullet (spec "Language seam", "`init --typescript`", "Presets"; stories 1–3; ADRs 0009, 0010). Add `"language": "typescript"` to `numenor.json` and the language seam. `init --typescript --pattern hexagonal`:

- refuses as the spec lists, including a TypeScript of 6.1 or newer (with the reason from ADR 0009);
- writes `.numenor/` from a new `kit/typescript/` (`eslint.config.js`, `tsconfig.json`, `prettier.config.js`, `dependency-cruiser.cjs` generated from `numenor.json`, `versions.json`, `README.md`), pins the tools in `devDependencies` and runs `npm install`;
- writes or extends the project's `eslint.config.js`, `tsconfig.json`, Prettier config and dependency-cruiser config, refusing an ESLint config it cannot extend;
- writes `numenor.json`, creates `src/core/`, `src/adapters/`, `src/entrypoints/`, and adds `"check": "numenor check"`.

Generating `.numenor/` is a pure function of the kit version and `numenor.json`, as for Python. Baselines, the check steps and the kit page are later tickets.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] On a throwaway repo with a `package.json` (TypeScript 6.0) and one clean `.ts` file, `init --typescript` writes the expected files and `git status` shows only those
- [ ] Each refusal gives its reason and leaves the tree unchanged; TypeScript 7 is refused with the ADR 0009 reason
- [ ] An existing flat `eslint.config.js` and `tsconfig.json` are extended, keeping the project's own settings
- [ ] With the real tools installed, `eslint`, `tsc --noEmit`, `prettier --check` and `depcruise` accept the written configs (checked by hand or in the opt-in e2e test)
- [ ] Tested through the CLI entry against temporary git repos, with the process runner faked
