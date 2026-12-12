# 01: Install Isengard in this repo

**What to build:** Set this repo up so Isengard can run its tickets, the same way as in other projects (spec, "Release and upgrades", step 1): a `package.json` with an exact pinned `@fredericogon/isengard` and an `isengard` script, Isengard's config, and the Sandcastle setup. The agent sandbox must be able to run Node 22 or later and `uv` (the Python tickets install and run Ruff, basedpyright, import-linter and pytest through uv), with network access for npm and PyPI.

**Blocked by:** None

**Status:** ready-for-human

- [ ] `npm run isengard -- run --dry-run` lists ticket 02 as ready
- [ ] `node --version` (22 or later) and `uv --version` both work inside the sandbox
- [ ] Committed on `main`
