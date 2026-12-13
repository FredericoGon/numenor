# 01: A project in a subfolder of its repository

**What to build:** Spec "Project folder" and story 9; ADR 0011. Make the folder where `numenor init` runs the project folder, for the existing Python path: git commands run from it, the loosening guard's diffs are limited to it (paths relative to it), and the guidance pointer goes in the repository root's `CLAUDE.md` or `AGENTS.md`, linking to `<folder>/docs/coding-standards.md`. At the repository root nothing changes.

**Blocked by:** None

**Status:** done

- [x] `init --python` in a subfolder of a throwaway repo writes everything inside the subfolder, and the pointer in the root's `CLAUDE.md` links to the subfolder's standards page
- [x] `check` run from the subfolder passes, and the loosening guard ignores changes outside the subfolder but catches a grown baseline inside it
- [x] Adoption at the repository root behaves as before (existing tests pass unchanged)
- [x] Tested end to end against throwaway git repositories

## Comments

- The project folder is the folder `init` runs in; other commands use the nearest folder from where they run, up to the repository root, that holds `numenor.json`.
- The git adapter now limits `status`, `diff` and `ls-files` to the current folder (`--relative`, `-- .`) and reads files with `rev:./path`, so the guard sees only paths relative to the project folder. At the repository root nothing changes.
- The real end-to-end test (`NUMENOR_E2E=1`, needs uv) was not run here; the subfolder tests use real git with the fake tool runner.
