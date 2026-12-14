# 10: Release 0.4.0

**What to build:** Release Númenor 0.4.0 by `docs/releasing.md`: the end-to-end test, `npm version 0.4.0`, the annotated tag, and `npm publish` from the maintainer's terminal (2FA). Update the README, `package.json` description and keywords, and `CONTEXT.md` ("a coding-standards kit for Python, TypeScript and Java projects"; the Preset and Baseline entries). Check the published package with `init --java` and `check` in a throwaway Maven project, and `init --python` and `--typescript` in theirs.

**Blocked by:** 09

**Status:** ready-for-human

- [ ] 0.4.0 is on npm and tagged `v0.4.0`
- [ ] Fresh installs pass `init` then `check` for all three languages
