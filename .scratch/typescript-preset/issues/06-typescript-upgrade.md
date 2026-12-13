# 06: `numenor upgrade` for TypeScript projects

**What to build:** Story 10. `upgrade` on a TypeScript project rewrites `.numenor/`, sets the kit-owned `devDependencies` to the new pins, runs `npm install`, and adds what the new version finds to the baselines (ESLint suppressions, the Prettier list, the type baseline), listing what grew. The result passes the check, including the loosening guard on an upgrade-only branch.

**Blocked by:** 05

**Status:** done

- [x] Upgrading an adopted project to a kit version with a new lint rule baselines its findings, and the check passes
- [x] An upgrade-only branch passes the loosening guard
- [x] Tested end to end with a fake newer kit version

## Comments

- `upgrade` branches on `language` in `numenor.json`. For TypeScript it rewrites `.numenor/`, sets the kit-owned `devDependencies` (keeping the rest of `package.json`), runs `npm install`, then `addNewTypescriptViolations` records what the tools now find: `eslint --suppress-all` (existing suppressions stay, so only new ones are added), unformatted files added to the `.prettierignore` block, and type error counts raised to the current counts. Each growth is listed.
- The loosening guard's existing upgrade-only rule already covers the files an upgrade touches (`package.json`, `package-lock.json`, `eslint-suppressions.json`, `.prettierignore`, `.numenor-baseline/types.json`, `.numenor/`), so no guard change was needed.
- The end-to-end test uses a fake newer kit and replayed tool output (`test/upgrade-typescript.test.ts`). It has not run against real npm tools; ticket 08 covers that.
