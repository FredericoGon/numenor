# 05: Release 0.5.1

**What to build:** Release Númenor 0.5.1, a patch version, following `docs/releasing.md`, once tickets 01 to 04 are merged. Update the README where the upgrade summary or the log's path is described.

- Before publishing, the opt-in real-tools tests pass for the three languages: `NUMENOR_E2E=1 npm test`.
- After publishing, check a fresh install in a Python, a TypeScript and a Java scratch project (step 8 of `docs/releasing.md`).
- Upgrade the TypeScript scratch project from 0.5.0 to 0.5.1 with a lint baseline in place, once on a branch of its own and once mixed with a source change, and read the output of each.

Publishing needs a person for npm's two-factor step.

**Blocked by:** 01, 02, 03, 04

**Status:** ready-for-human

- [ ] `NUMENOR_E2E=1 npm test` passes on the release commit
- [ ] `npm view @fredericogon/numenor version` is 0.5.1
- [ ] Fresh `init` and `check` pass in the three scratch projects
- [ ] The scratch upgrade lists the baseline files it changed, and the mixed branch gets the new explanation

## Comments
