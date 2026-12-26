# 10: Java's failing steps print the violations the baseline does not cover

**What to build:** Java's compile and Checkstyle steps compare their result with the lint baseline (`.numenor-baseline/lint.json`) in Númenor itself (`judgeCompile` and `judgeCheckstyle` in `src/core/languages/java/check.ts`, with `countErrorProneDiagnostics`, `readCheckstyleCounts` and `uncoveredLint` in `baselines.ts`). Today they add a summary per file and rule. Now, through the hook ticket 09 adds to the `Language` interface, they print the tool's own messages instead of the last 100 lines:

- **Compile (Error Prone):** for each file and `errorprone:<Check>` rule where `uncoveredLint` finds more diagnostics than the baseline records, print every Maven compiler line for that file and check (the `[WARNING] <file>:[line,col] [Check] message` lines `parseCompilerDiagnostics` matches), with the indented lines that follow and continue it (Error Prone prints the source line and a caret below some messages; see the `compile` `failWarningsMode` entry in `test/fixtures/java/captured/java-tools.json`). All identical violations are printed, as the new one cannot be told apart.
- **NullAway:** its findings are never baselined, so all of them are printed, in the same form.
- **Checkstyle:** for each uncovered file and `checkstyle:<Rule>` rule, print every Maven console line for it (`[ERROR] <file>:<line>:<col>: <message> [<Rule>]`, see the `checkstyle` `fail` entry), matched by file and by the rule in brackets, as `checkstyleRuleName` names it.
- Keep the short Númenor heading before the lines (the current "Error Prone diagnostics not covered by the lint baseline:", "violations not covered by the lint baseline:", the NullAway count line).
- **Format:** the format step lists the uncovered files and the `spotless:apply` hint, as it does today (`judgeFormat`), and prints no Spotless output: Spotless runs in a copy, and its tail would not help.
- If the compile or Checkstyle step fails without any uncovered violation (for example Maven or the compiler crashed, or the Checkstyle report is missing), it prints the last 100 lines as in ticket 02.
- If the check log cannot be written (ticket 03), the compile and Checkstyle steps print their short heading and then the tool's full output, as ticket 09 does for `tsc`.

Tests replay `test/fixtures/java/captured/java-tools.json` and the Checkstyle XML reports next to it. If a case needs output that is not there (for example two identical diagnostics in one file), capture it from the real tools on a throwaway copy of a project in `test/fixtures/java/projects/` (`boot3-violations` has deliberate violations) and add it, scrubbed to `<project>`, not written by hand. The real-tools Java test is in `test/e2e.test.ts`; run it in the background as `CLAUDE.md` says, if your sandbox has Maven and JDK 21.

**Blocked by:** 09

**Status:** done

- [x] An uncovered Error Prone diagnostic next to a covered one: only the uncovered one's lines, with their continuation lines, are printed
- [x] Several identical Error Prone diagnostics in one file, beyond the baseline's count: all are printed
- [x] Every NullAway finding is printed
- [x] An uncovered Checkstyle violation next to a covered one: only the uncovered one's line is printed
- [x] Several identical Checkstyle violations in one file, beyond the baseline's count: all are printed
- [x] With a log that cannot be written, the full output of a failing compile or Checkstyle step is printed
- [x] The format step lists the uncovered files, as today
- [x] A compile or Checkstyle step that fails with no uncovered violation prints the last 100 lines
- [x] Tests in `test/check-java.test.ts` cover the above with captured output

## Comments

- The spec names the continuation lines only for `tsc`. Error Prone's messages continue on indented lines too (the source line and caret), so I included them for the compile step; the reviewer may decide otherwise.
- When Checkstyle XML reports uncovered violations but no matching console lines appear in Maven output (for example if `<consoleOutput>` were turned off), `judgeCheckstyle` falls back to printing the per-file/rule summary with `printedOutput: []` so the heading is never left empty.
- Added `compile.failRepeatedErrorProne` to `test/fixtures/java/captured/java-tools.json`, captured from real Maven (`mvn -B -ntp -Pnumenor clean test-compile`) on a throwaway copy of `test/fixtures/java/projects/boot3-violations` with two `ArrayEquals` calls in `ErrorProneAndNullIssues.java` and scrubbed to `<project>`.
- Ran `NUMENOR_E2E=1 npx vitest run test/e2e.test.ts -t Java` against real JDK 21 and Maven 3.10.2; passed.
