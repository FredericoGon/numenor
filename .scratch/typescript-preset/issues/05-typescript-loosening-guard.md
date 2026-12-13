# 05: The loosening guard covers TypeScript

**What to build:** Spec "Loosening" and story 7. For TypeScript projects the loosening guard catches: changes to kit-owned files or to the kit-owned `devDependencies` entries; any baseline grown (`eslint-suppressions.json` counts, the `.prettierignore` list, the type baseline, legacy modules); a relaxed rule in the project's own ESLint config or `tsconfig.json` checking options; and a suppression comment added in a `.ts`, `.tsx`, `.mts` or `.cts` file (`// eslint-disable…`, `/* eslint-disable… */`, `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck`), identified by file and comment text as for Python. `approve-loosening` approves them. Update ADR 0003's list of suppressions.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] On a feature branch, each kind of loosening fails the check with what loosened; `approve-loosening` makes it pass
- [ ] Moving or removing a suppression is not a loosening
- [ ] A rule override that only tightens is not a loosening
- [ ] Core logic tested with in-memory fakes; commands end to end against throwaway repositories
