# 03: Print a check log path that resolves from any folder

**What to build:** When the project folder is not the repository root, `numenor check` prints the log's full path after "Full output:". `init`'s message that points to the log (`src/core/adoption-check.ts`) does the same. A project at the repository root keeps `node_modules/.cache/numenor/check.log`.

The log stays where it is; only the printed path changes. `CHECK_LOG_PATH` is still the relative path that the guard and the log writer use.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] In a subfolder project, the printed path is absolute and names the file that was written, whether the check ran from the project folder or from a folder inside it
- [ ] The same holds with `--verbose`, and for a failed check at the end of `init`
- [ ] At the repository root the output is unchanged

## Comments
