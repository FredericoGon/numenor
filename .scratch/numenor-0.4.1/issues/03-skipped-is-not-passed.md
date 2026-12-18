# 03: A skipped step is reported as skipped

**What to build:** In `src/core/check.ts`, a step skipped by `skipStep` prints `<name>: skipped (<reason>)`, and the step result records it as skipped (not failed). The summary marks it `skipped`, the same for a skipped loosening guard, and the last line reads `All 11 steps passed, 1 skipped.` or `2 of 12 steps failed, 1 skipped.`. `init`'s check section follows the same wording.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] A check run off a branch with no base (guard skipped) shows `skipped  loosening guard` and exits 0
- [ ] A skipped tool step shows `skipped`, not `passed`
- [ ] The counts in the last line exclude skipped steps from "passed"
- [ ] E2e and unit tests that match the summary text are updated
