# 04: A failed `init` says how to undo it

**What to build:** When `init` (any language) fails after writing files, its refusal ends with the commands that undo it: `git restore -- <edited tracked files>` and `rm -r -- <new files and folders>`, with paths relative to where the user ran it. `init` already refuses on uncommitted changes, so these commands return the project to its last commit. A failure before anything is written prints no undo.

**Blocked by:** none

**Status:** done

- [x] A Java `init` whose baselines step fails prints undo commands; running them leaves `git status` clean (test)
- [x] The same for a Python and a TypeScript `init` that fail after writing
- [x] In a subfolder adoption, paths outside the folder (the root guidance file) are included
- [x] A refusal before writing (for example missing JSpecify) prints no undo

## Comments

- New `src/core/init-undo.ts`: `recordWrites` wraps the file system for the length of `init` and remembers each write as an edited tracked file (known at HEAD → `git restore`) or a new file / topmost new folder (`rm -r`). Each language's `init*` now wraps an inner run and, on a `Refusal`, appends the commands via `refusedResult`; nothing written means no undo.
- Files written by tools, not by `init` (`uv.lock`, `package-lock.json`), are noted with `undo.note` before the tool runs; `rm -r` entries that don't exist at the end are left out.
- The subfolder criterion (root guidance file as `../CLAUDE.md`) is tested on the recorder directly, because every real failure happens before the guidance file is written.
- Tests: `test/init-undo.test.ts`.
