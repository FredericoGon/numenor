# 05: The loosening guard covers TypeScript

**What to build:** Spec "Loosening" and story 7. For TypeScript projects the loosening guard catches: changes to kit-owned files or to the kit-owned `devDependencies` entries; any baseline grown (`eslint-suppressions.json` counts, the `.prettierignore` list, the type baseline, legacy modules); a relaxed rule in the project's own ESLint config or `tsconfig.json` checking options; and a suppression comment added in a `.ts`, `.tsx`, `.mts` or `.cts` file (`// eslint-disable…`, `/* eslint-disable… */`, `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck`), identified by file and comment text as for Python. `approve-loosening` approves them. Update ADR 0003's list of suppressions.

**Blocked by:** 04

**Status:** done

- [x] On a feature branch, each kind of loosening fails the check with what loosened; `approve-loosening` makes it pass
- [x] Moving or removing a suppression is not a loosening
- [x] A rule override that only tightens is not a loosening
- [x] Core logic tested with in-memory fakes; commands end to end against throwaway repositories

## Comments

- Kit-owned file changes are compared with the base branch, except `.numenor/dependency-cruiser.cjs`, which is generated from `numenor.json` (whose growth is checked separately and which shrinks legitimately).
- ESLint config and `tsconfig.json` are read textually: `rules` blocks and `ignores` arrays of `eslint.config.js` (a rule new in the project counts as lowered if set below `error`), and the checking options and `exclude` of `tsconfig.json` (JSONC).
- An upgrade-only branch (kit version changed, only kit/manifest/baseline files touched) is exempt from kit-file, dependency and baseline-growth findings.
- `approve-loosening` now accepts TypeScript projects.
