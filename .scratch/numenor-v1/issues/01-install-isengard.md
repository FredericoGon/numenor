# 01: Install Isengard in this repo

**What to build:** Set this repo up so Isengard can run its tickets, the same way as in other projects (spec, "Release and upgrades", step 1): a `package.json` with an exact pinned `@fredericogon/isengard` and an `isengard` script, Isengard's config, and the Sandcastle setup. The agent sandbox must be able to run Node 22 or later and `uv` (the Python tickets install and run Ruff, basedpyright, import-linter and pytest through uv), with network access for npm and PyPI.

**Blocked by:** None

**Status:** done

- [x] `npm run isengard -- run --dry-run` lists ticket 02 as ready
- [x] `node --version` (22 or later) and `uv --version` both work inside the sandbox
- [x] Committed on `main`

## Comments

- Isengard 0.12.0 pinned in `package.json`; `.isengard/config.json` uses the defaults (implementer then reviewer, bwrap) with `npm install` as setup.
- bwrap leaves folders inside the user's home out of the sandbox, so a uv installed in `~/.local/bin` is invisible there. uv was installed system-wide (`/usr/bin/uv`, 0.13.8) from the distribution's packages; Node is system-wide too.
- The agent's token is in the gitignored `.sandcastle/.env`.
