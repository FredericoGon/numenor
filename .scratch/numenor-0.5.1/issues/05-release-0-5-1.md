# 05: Release 0.5.1

**What to build:** Release Númenor 0.5.1, a patch version, following `docs/releasing.md`, once tickets 01 to 04 are merged. Update the README where the upgrade summary or the log's path is described.

- Before publishing, the opt-in real-tools tests pass for the three languages: `NUMENOR_E2E=1 npm test`.
- After publishing, check a fresh install in a Python, a TypeScript and a Java scratch project (step 8 of `docs/releasing.md`).
- Upgrade the TypeScript scratch project from 0.5.0 to 0.5.1 with a lint baseline in place, once on a branch of its own and once mixed with a source change, and read the output of each.

Publishing needs a person for npm's two-factor step.

**Blocked by:** 01, 02, 03, 04

**Status:** done

- [x] `NUMENOR_E2E=1 npm test` passes on the release commit
- [x] `npm view @fredericogon/numenor version` is 0.5.1
- [x] Fresh `init` and `check` pass in the three scratch projects
- [x] The scratch upgrade lists the baseline files it changed, and the mixed branch gets the new explanation

## Comments

- Before publishing: `NUMENOR_E2E=1 npm test` passed (503 tests, all six real-tools tests included) on `main` with the version set to 0.5.1. The release commit differs from that code only in the README; on it, `npm run check` passed.
- Published 0.5.1 to npm and pushed tag `v0.5.1`. Fresh installs of 0.5.1 from npm pass `init` then `check` in a Python, a TypeScript and a Java project: "All 10 steps passed, 1 skipped." for Python and TypeScript, "All 11 steps passed, 1 skipped." for Java; the skipped step is the loosening guard on the base branch. On a branch the guard runs too, and every step passed.
- Upgrade from 0.5.0 in a TypeScript project with one baselined lint violation: `upgrade` lists `eslint-suppressions.json` under "Changed baseline files" (it gains its final newline), and the check passes on the upgrade-only branch. With a source file added to the branch, only the guard fails: it says the branch upgrades from 0.5.0 to 0.5.1 and also changes `src/core/two.ts`, and asks for the upgrade to go on a branch of its own.
- Seen on the way, and not a Númenor bug: npm drops the final newline of a `package.json` written on one line, then restores it on a later install. A baseline that recorded the file as unformatted then has a stale entry after the upgrade; `numenor baseline --shrink` removes it, as the check says.
