# 04: A failed `init` says how to undo it

**What to build:** When `init` (any language) fails after writing files, its refusal ends with the commands that undo it: `git restore -- <edited tracked files>` and `rm -r -- <new files and folders>`, with paths relative to where the user ran it. `init` already refuses on uncommitted changes, so these commands return the project to its last commit. A failure before anything is written prints no undo.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] A Java `init` whose baselines step fails prints undo commands; running them leaves `git status` clean (test)
- [ ] The same for a Python and a TypeScript `init` that fail after writing
- [ ] In a subfolder adoption, paths outside the folder (the root guidance file) are included
- [ ] A refusal before writing (for example missing JSpecify) prints no undo
