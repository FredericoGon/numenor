# 12: Opt-in end-to-end test with real tools

**What to build:** A test that proves the kit against real uv and real tools (spec, "Testing Decisions"; story 36), skipped unless `NUMENOR_E2E=1`. On a throwaway Python project in a temporary git repo, with violations in existing code: `init` then `check` passes; adding a violation in a new file fails; on a feature branch, growing a baseline fails; after `approve-loosening` it passes. The README says how to run it.

**Blocked by:** 07, 11

**Status:** done

- [x] `NUMENOR_E2E=1 npm test` runs it with real tools and it passes
- [x] Without the variable it is skipped, and `npm run check` stays fast

## Comments

- The test calls `main()` in-process with the real process runner, on a copy of the `legacy` fixture project. The "grown baseline" is a new commented-out-code line in a legacy file plus an `ERA001` entry added by hand to the lint baseline (E402/E711 are not reported by the pinned Ruff's default set, so they went stale).
- Run once with `NUMENOR_E2E=1` against real uv: passes in about 11 s.
- Human review: merged main (with `upgrade`) in, ran `NUMENOR_E2E=1` against real uv locally (passes in about 15 s), confirmed it is skipped in `npm run check`, and tightened the grown-baseline assertion to name the exact loosening (`lint baseline: added myapp/legacy.py ERA001`).
