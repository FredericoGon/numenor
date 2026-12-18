# 07: Release 0.4.1

**What to build:** Bump to 0.4.1, update the changelog and the kit pages for 01–06, and publish as in `docs/releasing.md`. Check a fresh install from npm in a Python, a TypeScript and a Java project, the Java one with the Lombok `@NonNull` fixture.

**Blocked by:** 01, 02, 03, 04, 05, 06

**Status:** done

- [x] `npm view @fredericogon/numenor version` is 0.4.1
- [x] Fresh `init` and `check` pass in the three projects

## Comments

- Release prep: README updated for 05, 06 and 04 (the summary lists, the warnings, the undo commands). The repository has no changelog, so the release notes live in the tag and this spec. `NUMENOR_E2E=1 npm test` passed on the prep branch: 396 tests, all five end-to-end tests included.
- Published 0.4.1 to npm and pushed tag `v0.4.1`. Fresh installs of 0.4.1 from npm pass `init` then `check` in a Python, a TypeScript and a Java project (Boot 3, a legacy class): "All 10 steps passed, 1 skipped." for Python and TypeScript, "All 11 steps passed, 1 skipped." for Java; the skipped step is the loosening guard on the base branch. The fresh Java project had no Lombok `@NonNull` class; the real-tools Java end-to-end test, which has one, passed on the release commit's code before publishing.
