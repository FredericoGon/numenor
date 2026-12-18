# 02: A failed tool step shows the tool's real error

**What to build:** One helper that turns a failed run into its detail, used everywhere the code now writes `(run.stderr || run.stdout).trim()` (Java `init` and baselines, TypeScript baselines, the Python ratchet). For Maven: the `[ERROR]` lines of stdout, else the last 20 lines of stdout and stderr. For the other tools: stderr without JVM `Picked up ...` lines, else the last 20 lines of stdout. Step failure notes in the check go through it too.

**Blocked by:** none

**Status:** done

- [x] A Maven run whose stderr is only `Picked up JAVA_TOOL_OPTIONS: ...` and whose stdout has `[ERROR]` lines shows those lines (replayed output test)
- [x] A Maven run with no `[ERROR]` lines shows its last lines
- [x] Ruff, basedpyright and ESLint failures still show what they showed before
- [x] No `stderr || stdout` left in `src/`

## Comments

- Added `src/core/failure-detail.ts` with `failureDetail(tool, run)` (Maven: `[ERROR]` lines of stdout, else last 20 lines of stdout + stderr with JVM `Picked up <VAR>:` lines stripped; other tools: stderr without JVM `Picked up <VAR>:` lines, else last 20 lines of stdout) and `failureSummaryLine(tool, run)` built on top of it for single-line check step failure notes.
- Routed all `(run.stderr || run.stdout)` sites, the `.stderr.trim()` failure sites (`uv lock`, `basedpyright --writebaseline`, `npm install`), `readCheckstyleCounts` missing/empty-XML errors, `javaFailureNote`, and `lint-imports` fallback failure notes through the helper.
- Updated `test/check-java.test.ts` where `checkstyle:check` and `mvn test` now include their Maven failure note in `FAILED (exit code 1: ...)`.
- Captured real Maven 3.10.0 / OpenJDK 21 offline plugin and POM failures with `JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8` for `test/failure-detail.test.ts`, and verified the helper directly against live Maven output.
