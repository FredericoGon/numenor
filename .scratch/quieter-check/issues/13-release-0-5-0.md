# 13: Release 0.5.0

**What to build:** Release Númenor 0.5.0, a minor version because it adds new behaviour, following `docs/releasing.md`, once tickets 01 to 12 are merged.

- Before publishing, the opt-in real-tools tests pass for the three languages: `NUMENOR_E2E=1 npm test`.
- Check the "running" line once by eye in a real terminal: run `npm run check` in an adopted project and watch each step's `running  <name>` line be replaced by its result; then run it piped (`npm run check | cat`) and see no running line or control characters.
- After publishing, check a fresh install in a Python, a TypeScript and a Java scratch project (step 8 of `docs/releasing.md`), and that each writes `node_modules/.cache/numenor/check.log`.

**Blocked by:** 01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12

**Status:** ready-for-human

- [ ] `NUMENOR_E2E=1 npm test` passes on the release commit
- [ ] The running line looks right in a real terminal and is absent when piped
- [ ] `npm view @fredericogon/numenor version` is 0.5.0
- [ ] Fresh `init` and `check` pass in the three scratch projects, with the new step lines and the log
