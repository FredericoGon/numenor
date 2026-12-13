# 13: Release Númenor 0.1.0

**What to build:** Publish `@fredericogon/numenor@0.1.0` to npm from the maintainer's terminal (npm 2FA), the same way as Isengard (spec, "Release and upgrades", step 2). Before publishing: `npm run check` and the opt-in end-to-end test pass, the README describes the commands, and `npm pack --dry-run` shows only `dist/`, `kit/`, `README.md`, `LICENSE` and `package.json`.

**Blocked by:** 08, 09, 12

**Status:** done

- [x] `npm view @fredericogon/numenor version` prints 0.1.0
- [x] A tag `v0.1.0` is pushed

## Comments

- 0.1.0 published on 2026-12-12, after adding `prepack`/`prepublishOnly`, `publishConfig.access`, the README's usage section and `docs/releasing.md`. Installed from npm into a scratch Python project: `init` then `check` passed all 11 steps.
- 0.1.1 published on 2026-12-13 with the fix from the first pilot adoption: the format baseline records Markdown and notebook files too (PR #12).
