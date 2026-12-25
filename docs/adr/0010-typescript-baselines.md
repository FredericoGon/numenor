# TypeScript baselines: ESLint's suppressions file, a Prettier ignore list and a Númenor type baseline

The ratchet (ADR 0003) needs a baseline per check. For TypeScript:

- **Lint**: ESLint's own suppressions file, `eslint-suppressions.json` (counts per file and rule), written with `eslint --suppress-all` at adoption and listed in `.prettierignore`, since ESLint writes it in its own style. ESLint itself fails when an entry no longer occurs, and `--prune-suppressions` removes stale ones.
- **Format**: the files Prettier would change at adoption, listed in the project's `.prettierignore` between Númenor's markers.
- **Types**: `tsc` has no baseline, so Númenor keeps one, `.numenor-baseline/types.json`: the count of each error code per file. The check fails when a file has an error not covered by it, and when an entry is stale. Some configuration errors, and a syntax error in any source file, stop `tsc` before it checks types, so the errors it then leaves out are not proof of a fix: no entry is called stale, removed or recorded until they are fixed. Error codes do not tell a syntax error from a type error, so Númenor runs `tsc` once more with `--noCheck`, which reports only the former; it does so only when a baseline would change.
- **Architecture**: legacy modules (files outside the layers) in `numenor.json`, as for Python.

The kit's tsconfig turns on checking options only (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`), never module or build options, which differ between projects; the errors they find in existing code go into the type baseline. It is used only by the check: `.numenor/tsconfig.json` extends the project's `tsconfig.json` and the check runs `tsc -p .numenor/tsconfig.json`. The project's own `tsc`, build and editor keep the project's settings, because they know nothing of the type baseline: in 0.3.0 the project's tsconfig extended the kit's, and a project with existing type errors could no longer build.

A new suppression comment is a loosening, as for Python: `// eslint-disable…` must name its rule and give a reason, `@ts-ignore` and `@ts-nocheck` are banned, and `@ts-expect-error` needs a reason. Unused disable comments fail the check.

## Considered options

- **Stricter options for new files only** (two tsconfigs): rejected; files would have to be moved over one by one, and the debt report could not count what is left.
- **No stricter options than the project already has**: rejected; the preset would not raise the standard.
