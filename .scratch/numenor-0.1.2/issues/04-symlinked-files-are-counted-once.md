# 04: A symlinked file's debt is counted once

**What to build:** Spec item 4 and story 5 (#15). Wherever Númenor reads paths from tool output (Ruff, the format check, basedpyright) in `init`, `check` and `baseline`, resolve each path to its real file inside the repository and drop duplicate entries, so a symlinked file's violations are recorded, checked and reported once, under the target's path. A symlink to a file outside the repository keeps its own path. Path resolution goes through the filesystem port.

**Blocked by:** None

**Status:** done

- [x] On a project with a root script symlinked into a subfolder, `init` records the script's debt once, under the target's path, and `check` passes
- [x] `baseline --report` lists the file once, and the totals count it once
- [x] Fixing the target clears the entry, and `baseline --shrink` removes it
- [x] Core logic tested with fakes; end to end against a throwaway repository with a real symlink

## Comments

- `FileSystem` gained `realPath`. Reported paths (Ruff lint and format, basedpyright) go through `reportedPath` in `ratchet.ts`: a path whose real file is inside the repository is named by the target; one pointing outside keeps its own path. Duplicate basedpyright findings (same file, line, rule and range) are dropped.
- Decision: the architecture ratchet also lists Python files by walking the filesystem, so a symlinked `.py` file pointing at a file inside the repository is skipped there, so its module is not counted a second time. The target is listed under its own path.
- The end-to-end test (`test/symlinks.test.ts`) uses a real symlink in a throwaway git repository, but replays hand-written tool output that reports both paths, as the spec describes. No real Ruff/basedpyright output with a symlink was captured; the opt-in `NUMENOR_E2E=1` test was not extended, so a human may want to run the real tools once on a symlinked file.
