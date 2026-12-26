# 13: Release 0.5.0

**What to build:** Release Númenor 0.5.0, a minor version because it adds new behaviour, following `docs/releasing.md`, once tickets 01 to 12 are merged.

- Before publishing, the opt-in real-tools tests pass for the three languages: `NUMENOR_E2E=1 npm test`.
- Check the "running" line once by eye in a real terminal: run `npm run check` in an adopted project and watch each step's `running  <name>` line be replaced by its result; then run it piped (`npm run check | cat`) and see no running line or control characters.
- After publishing, check a fresh install in a Python, a TypeScript and a Java scratch project (step 8 of `docs/releasing.md`), and that each writes `node_modules/.cache/numenor/check.log`.

**Blocked by:** 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12

**Status:** done

- [x] `NUMENOR_E2E=1 npm test` passes on the release commit
- [x] The running line looks right in a real terminal and is absent when piped
- [x] `npm view @fredericogon/numenor version` is 0.5.0
- [x] Fresh `init` and `check` pass in the three scratch projects, with the new step lines and the log

## Comments

- Before publishing: `NUMENOR_E2E=1 npm test` passed on the code before the version change (476 tests, all six real-tools tests included). On the release commit, `npm run check` passed (470 tests, the real-tools ones skipped) and the six real-tools tests passed in a run of their own.
- The running line was looked at in a real terminal: each step's line was replaced by its result and none was left behind. Piped, the check printed no running line and no control characters.
- Published 0.5.0 to npm and pushed tag `v0.5.0`. Fresh installs of 0.5.0 from npm pass `init` then `check` in a Python, a TypeScript and a Java project (Boot 3, a legacy class, a Lombok `@NonNull` constructor): "All 10 steps passed, 1 skipped." for Python and TypeScript, "All 11 steps passed, 1 skipped." for Java; the skipped step is the loosening guard on the base branch. On a branch the guard runs too, and every step passed. Each project shows the step lines and writes `node_modules/.cache/numenor/check.log`, which git does not see.
