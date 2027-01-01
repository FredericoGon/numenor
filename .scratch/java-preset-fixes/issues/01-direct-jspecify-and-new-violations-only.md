# 01: `init` asks for a direct JSpecify, and the Checkstyle summary counts only new violations

**Type:** bug

**What to fix:** two small problems in the Java preset, from FredericoGon/numenor#99. No spec: everything needed is in this ticket.

**1. `init` accepts a JSpecify that only another library brings in**

- **Reproduce:** run `numenor init --java` in a project whose `dependency:tree` shows `org.jspecify:jspecify` only under another dependency. The captured `dependencyTree.boot4` output in `test/fixtures/java/captured/java-tools.json` is such a tree: JSpecify sits under `spring-core`.
- **Expected:** `init` refuses, writes nothing, and prints the dependency to add to `pom.xml`. The message says that JSpecify must be a direct dependency and, in this case, that the project gets it only through another library.
- **Actual:** `init` goes ahead. Removing or changing that library later takes JSpecify away and breaks the build, because the layer packages use `@NullMarked`.
- **Where:** `JSPECIFY_COMPILE` and `checkDependencies` in `src/core/languages/java/init.ts`. The pattern matches the dependency at any depth of the tree.
- **This reverses an earlier decision.** The Java preset's spec accepted a transitive JSpecify, and the test "accepts transitive JSpecify and JUnit 6 (Spring Boot 4) and uses ./mvnw when present" in `test/init-java.test.ts` holds it. Change that test: JUnit 6 through another library and `./mvnw` must still be covered as accepted, with a direct JSpecify.

**2. The closing summary counts Checkstyle violations the baseline already holds**

- **Reproduce:** run `numenor check` in a Java project whose lint baseline covers some Checkstyle violations, with at least one new violation. The test "prints only the uncovered Checkstyle violation when others in the same and other files are covered" in `test/check-java.test.ts` sets this up with 14 violations, 13 of them covered.
- **Expected:** the closing summary counts only the violations the baseline does not cover and names their rules, in the style the compile step already uses: `1 violation (MethodLength)`, or `2 violations (...)`. The number is how many more there are than the baseline records.
- **Actual:** the summary repeats Maven's own sentence, "There are 14 errors reported by Checkstyle", which also counts the 13 covered ones.
- **Where:** `javaFailureNote` in `src/core/languages/java/check.ts`. `compileNote` there does this for the compile step; Checkstyle has no equivalent and falls through to `failureSummaryLine`.

**Unchanged:**

- A JUnit Jupiter that comes through another library is still accepted.
- A direct JSpecify with `compile` or `provided` scope is accepted, and one with `test` scope is refused, as today.
- `init` never edits the project's own dependencies.
- Projects that already adopted the preset are not affected: `check` and `upgrade` do not gain a JSpecify check.
- Which violations fail the Checkstyle step, the lines printed under it, and the full output in the check log.
- When Checkstyle itself crashes or its report can't be read, the summary still shows Maven's reason.

**Blocked by:** none

**Status:** done

**Size:** small (~100 lines)

- [x] A test with a JSpecify found only under another library expects `init` to refuse, write nothing and print the dependency to add; it fails on the old code
- [x] Tests show that a direct JSpecify is accepted with JUnit 6 coming through another library, whether JSpecify is the tree's last entry (`\-`) or not (`+-`)
- [x] A test with a partly covered Checkstyle report expects the closing summary to count only the uncovered violations and not to contain "There are 14 errors"; it fails on the old code
- [x] A test shows that a Checkstyle crash still gives Maven's reason in the summary
- [x] `README.md` (the Java requirements) and ADR 0012 say that JSpecify must be a direct dependency, including for Spring Boot 4 projects, and `.scratch/java-preset/spec.md` no longer says it may come transitively
- [x] The cause of each problem is written under `## Comments`
- [x] `npm run check` passes

## Comments

- The JSpecify pattern matched the coordinates and compile scope anywhere in Maven's dependency tree. Adoption now checks indentation to require a top-level entry, and the refusal explains when JSpecify appears only through another library. Both direct branch markers were verified against real Spring Boot 4 dependency trees with transitive JUnit 6.
- The Checkstyle step already subtracted the lint baseline when deciding what failed and what to print. The closing summary used Maven's total because it had no Checkstyle failure note. It now sums the excess counts by file and rule and lists each rule once. Maven's reason remains available when the report is missing or unreadable.
- The Java end-to-end test passed. A live Checkstyle report with 14 errors yielded `1 violation (MethodLength)` with 13 covered. The built CLI kept the complete check log with both an early-closing pipe and a slow reader.
- Maven can color its `[INFO]` prefix even in batch mode. Adoption strips those terminal escape sequences before reading the tree, and the test for the last branch marker covers the colored prefix.
