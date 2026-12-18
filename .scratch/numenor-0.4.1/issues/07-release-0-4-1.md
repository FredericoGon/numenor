# 07: Release 0.4.1

**What to build:** Bump to 0.4.1, update the changelog and the kit pages for 01–06, and publish as in `docs/releasing.md`. Check a fresh install from npm in a Python, a TypeScript and a Java project, the Java one with the Lombok `@NonNull` fixture.

**Blocked by:** 01, 02, 03, 04, 05, 06

**Status:** ready-for-human

- [ ] `npm view @fredericogon/numenor version` is 0.4.1
- [ ] Fresh `init` and `check` pass in the three projects

## Comments

- Release prep: README updated for 05, 06 and 04 (the summary lists, the warnings, the undo commands). The repository has no changelog, so the release notes live in the tag and this spec. `NUMENOR_E2E=1 npm test` passed on the prep branch: 396 tests, all five end-to-end tests included.
