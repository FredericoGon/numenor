# 04: A symlinked file's debt is counted once

**What to build:** Spec item 4 and story 5 (#15). Wherever Númenor reads paths from tool output (Ruff, the format check, basedpyright) in `init`, `check` and `baseline`, resolve each path to its real file inside the repository and drop duplicate entries, so a symlinked file's violations are recorded, checked and reported once, under the target's path. A symlink to a file outside the repository keeps its own path. Path resolution goes through the filesystem port.

**Blocked by:** None

**Status:** done

- [x] On a project with a root script symlinked into a subfolder, `check` passes after `init`, and the report counts the script once, under the target's path
- [x] `baseline --report` lists the file once, and the totals count it once
- [x] Fixing the target clears the entry, and `baseline --shrink` removes it
- [x] Core logic tested with fakes; end to end against a throwaway repository with a real symlink

## Comments

- `FileSystem` gained `realPath`. `baseline --report` counts a file that is a symlink to another file in the repository once: its entries are dropped from the report and the totals, and the target's line says `also reached as <link>`.
- Human review: the first version recorded the debt only under the target's path. With the real tools that fails the check right after `init`: Ruff and basedpyright report the symlink's own path, which the baselines then no longer covered (`ruff format --check` and `ruff check` failed, and the type baseline had stale entries). The review changed it: the baselines keep both paths, as the tools report them, and only the debt report counts the file once. Fixing the target still clears both, and `baseline --shrink` removes both. The opt-in `NUMENOR_E2E=1` test now covers a symlinked script with the real tools.
