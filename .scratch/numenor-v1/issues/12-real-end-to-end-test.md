# 12: Opt-in end-to-end test with real tools

**What to build:** A test that proves the kit against real uv and real tools (spec, "Testing Decisions"; story 36), skipped unless `NUMENOR_E2E=1`. On a throwaway Python project in a temporary git repo, with violations in existing code: `init` then `check` passes; adding a violation in a new file fails; on a feature branch, growing a baseline fails; after `approve-loosening` it passes. The README says how to run it.

**Blocked by:** 07, 11

**Status:** ready-for-agent

- [ ] `NUMENOR_E2E=1 npm test` runs it with real tools and it passes
- [ ] Without the variable it is skipped, and `npm run check` stays fast
