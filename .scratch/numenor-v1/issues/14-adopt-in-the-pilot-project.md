# 14: Adopt Númenor in the pilot project

**What to build:** The pilot project (a Python command-line project already run through Isengard) adopts 0.1.0 on a branch `numenor-0.1.0` (spec, "Release and upgrades", step 3): `npm install -D --save-exact @fredericogon/numenor@0.1.0`, `npx --no numenor init --python --pattern hexagonal --package <name>`, then its `docs/coding-standards.md` is trimmed of rules that repeat the kit, and the change goes through a pull request the maintainer reviews and merges. Anything surprising goes back to this repo as an idea issue, worded without the pilot's name.

**Blocked by:** 13

**Status:** ready-for-human

- [ ] `npm run check` passes on the branch and after the merge
- [x] The adoption ADR and the guidance section are in the pilot's repo
- [x] Findings are filed here as idea issues, if any

## Comments

- Adopted 0.1.1, not 0.1.0, on a branch `numenor-0.1.1`: a trial of 0.1.0 found that the format baseline dropped a README whose Python code block Ruff 0.17 would reformat, so `check` failed right after `init`. Fixed in PR #12 and released as 0.1.1.
- The pilot had no `pyproject.toml`; its adoption PR adds one declaring its HTTP library and pytest's `pythonpath`, so its tests run under uv (pytest also finds two older test folders the project's own test command never ran).
- `check` passes all 11 steps on the branch. The PR waits for the maintainer's review and merge; the first box is ticked after the merge.
- Findings filed as idea issues #13 (a second Coding standards section in `CLAUDE.md`) and #14 (`init` does not warn when the check fails right after adoption).
