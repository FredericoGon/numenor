# 06: `numenor upgrade` for TypeScript projects

**What to build:** Story 10. `upgrade` on a TypeScript project rewrites `.numenor/`, sets the kit-owned `devDependencies` to the new pins, runs `npm install`, and adds what the new version finds to the baselines (ESLint suppressions, the Prettier list, the type baseline), listing what grew. The result passes the check, including the loosening guard on an upgrade-only branch.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Upgrading an adopted project to a kit version with a new lint rule baselines its findings, and the check passes
- [ ] An upgrade-only branch passes the loosening guard
- [ ] Tested end to end with a fake newer kit version
