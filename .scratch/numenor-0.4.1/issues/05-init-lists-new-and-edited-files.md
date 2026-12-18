# 05: `init`'s summary separates new files from edited ones

**What to build:** `init`'s summary (Java, Python, TypeScript) replaces "Wrote or changed:" with two lists: "Created:" and "Edited (already in the repository):", decided by whether the file existed before `init` ran. Edited hand-written files, such as `pom.xml` or the guidance file, are then visible at a glance.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] A Java adoption lists `pom.xml` under Edited and `numenor.json` under Created
- [ ] An adoption into a project with an existing `CLAUDE.md` lists it under Edited
- [ ] The Python and TypeScript summaries do the same
