# 08: Real end-to-end test for TypeScript

**What to build:** Extend the opt-in end-to-end test (`NUMENOR_E2E=1`) with a TypeScript project in a subfolder of a throwaway repository, using real npm installs: `init --typescript` on code with lint, format and type violations; `check` passes; a new violation fails; a grown baseline and an added `// eslint-disable-next-line` fail the loosening guard; `approve-loosening` makes it pass; `upgrade` to the same version changes nothing.

**Blocked by:** 01, 06, 07

**Status:** ready-for-human

- [ ] `NUMENOR_E2E=1 npm test` passes with the new test (agents cannot download tools in the sandbox: a human runs it in review)
- [x] Without the variable, the test is skipped

## Comments

The first criterion is left unticked: the sandbox cannot download npm tools, so the new test was written but never run against real tools. A human should run `NUMENOR_E2E=1 npm test` in review. Things to check if it fails:

- the messages asserted: `lint baseline: added src/legacy.ts` and `suppression: added src/core/ok.ts`;
- `upgrade` on the same version exits 0 and leaves `git status` clean;
- the `typescript: "~6.0.0"` range installs a 6.0.x.
