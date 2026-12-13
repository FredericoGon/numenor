# 08: Real end-to-end test for TypeScript

**What to build:** Extend the opt-in end-to-end test (`NUMENOR_E2E=1`) with a TypeScript project in a subfolder of a throwaway repository, using real npm installs: `init --typescript` on code with lint, format and type violations; `check` passes; a new violation fails; a grown baseline and an added `// eslint-disable-next-line` fail the loosening guard; `approve-loosening` makes it pass; `upgrade` to the same version changes nothing.

**Blocked by:** 01, 06, 07

**Status:** ready-for-agent

- [ ] `NUMENOR_E2E=1 npm test` passes with the new test (agents cannot download tools in the sandbox: a human runs it in review)
- [ ] Without the variable, the test is skipped
