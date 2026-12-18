# 02: A failed tool step shows the tool's real error

**What to build:** One helper that turns a failed run into its detail, used everywhere the code now writes `(run.stderr || run.stdout).trim()` (Java `init` and baselines, TypeScript baselines, the Python ratchet). For Maven: the `[ERROR]` lines of stdout, else the last 20 lines of stdout and stderr. For the other tools: stderr without JVM `Picked up ...` lines, else the last 20 lines of stdout. Step failure notes in the check go through it too.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] A Maven run whose stderr is only `Picked up JAVA_TOOL_OPTIONS: ...` and whose stdout has `[ERROR]` lines shows those lines (replayed output test)
- [ ] A Maven run with no `[ERROR]` lines shows its last lines
- [ ] Ruff, basedpyright and ESLint failures still show what they showed before
- [ ] No `stderr || stdout` left in `src/`
