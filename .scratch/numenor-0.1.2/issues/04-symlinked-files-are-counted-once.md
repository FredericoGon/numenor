# 04: A symlinked file's debt is counted once

**What to build:** Spec item 4 and story 5 (#15). Wherever Númenor reads paths from tool output (Ruff, the format check, basedpyright) in `init`, `check` and `baseline`, resolve each path to its real file inside the repository and drop duplicate entries, so a symlinked file's violations are recorded, checked and reported once, under the target's path. A symlink to a file outside the repository keeps its own path. Path resolution goes through the filesystem port.

**Blocked by:** None

**Status:** ready-for-agent

- [ ] On a project with a root script symlinked into a subfolder, `init` records the script's debt once, under the target's path, and `check` passes
- [ ] `baseline --report` lists the file once, and the totals count it once
- [ ] Fixing the target clears the entry, and `baseline --shrink` removes it
- [ ] Core logic tested with fakes; end to end against a throwaway repository with a real symlink
