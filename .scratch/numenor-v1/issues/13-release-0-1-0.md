# 13: Release Númenor 0.1.0

**What to build:** Publish `@fredericogon/numenor@0.1.0` to npm from the maintainer's terminal (npm 2FA), the same way as Isengard (spec, "Release and upgrades", step 2). Before publishing: `npm run check` and the opt-in end-to-end test pass, the README describes the commands, and `npm pack --dry-run` shows only `dist/`, `kit/`, `README.md`, `LICENSE` and `package.json`.

**Blocked by:** 08, 09, 12

**Status:** ready-for-human

- [ ] `npm view @fredericogon/numenor version` prints 0.1.0
- [ ] A tag `v0.1.0` is pushed
