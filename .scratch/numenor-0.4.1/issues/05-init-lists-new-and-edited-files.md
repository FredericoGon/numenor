# 05: `init`'s summary separates new files from edited ones

**What to build:** `init`'s summary (Java, Python, TypeScript) replaces "Wrote or changed:" with two lists: "Created:" and "Edited (already in the repository):", decided by whether the file existed before `init` ran. Edited hand-written files, such as `pom.xml` or the guidance file, are then visible at a glance.

**Blocked by:** none

**Status:** done

- [x] A Java adoption lists `pom.xml` under Edited and `numenor.json` under Created
- [x] An adoption into a project with an existing `CLAUDE.md` lists it under Edited
- [x] The Python and TypeScript summaries do the same

## Comments

- Existence is snapshotted before `init` writes: plan files and the lock file before the plan is written, docs files (`CLAUDE.md`, `docs/coding-standards.md`, `.gitignore`) before they are written. Java's baseline files are always Created.
- `uv.lock` (Python) and `package-lock.json` (TypeScript) are now classified too, instead of the old fixed "(uv lock)" / "(npm install)" lines.
