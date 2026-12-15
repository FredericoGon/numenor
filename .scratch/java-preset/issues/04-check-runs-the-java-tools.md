# 04: `numenor check` runs the Java tools

**What to build:** The check steps for Java (spec "Check steps (Java)"; stories 4, 7, 9; ADRs 0013, 0015): integrity of `.numenor/` and the marked pom region, `spotless:check`, the Error Prone and NullAway compile (`clean test-compile`), `checkstyle:check`, the layer rules as their own step, the project's tests, the `@NullMarked` check of the layer packages, module placement (a new `.java` file outside the layers fails, a deleted legacy file is stale). Every step runs as `mvn -B -ntp -Pnumenor …` (the project's own `mvnw` when it has one) through the process runner. Reporting is as for the other languages: each failure is attributable to one step.

- The compile step fails on any Error Prone or NullAway diagnostic. They are all printed as warnings, so Maven's exit code does not show them: parse `[CheckName]` after a position of the form `:[line,col]` or `:[line]`.
- The `@NullMarked` check is the kit's own, not a Maven step: every package with `.java` files under `core/`, `adapters/` or `entrypoints/` has a `package-info.java` marked `@NullMarked` (ADR 0013).
- After the last Maven step, whether the check passes or fails, delete `target/test-classes/<base package>/NumenorArchitectureTest.class` (ADR 0012). Not right after the layer rules: the project's tests also run with the profile, which compiles the class again.

Baselines are not read yet: this ticket's check passes on a clean project and fails on any violation, so `spotless:check` passing or failing is enough here. Ticket 05 replaces it with the full file list.

**Blocked by:** 03

**Status:** done

- [x] On a clean adopted project every step passes
- [x] A class in `core` importing `java.io.File`, `jakarta.persistence`, `org.springframework.transaction` or `org.springframework.web`, or depending on an adapter or a cycle, fails the layer step with the rule named; the same code in `adapters` passes; `@Component` and `org.slf4j` in `core` pass
- [x] A class in `core` using a legacy class fails the layer step; `java.net.URI` and `java.io.Serializable` in `core` pass, `java.io.IOException` fails
- [x] An Error Prone and a NullAway diagnostic each fail the compile step although Maven exits 0, with and without a column in the position
- [x] The compiled `NumenorArchitectureTest.class` is gone after a passing check and after a failing one
- [x] Generated sources and MapStruct `*Impl` classes are not reported by Error Prone, NullAway or Checkstyle
- [x] A project's own ArchUnit test still runs as part of the project's tests
- [x] A new unmarked package, a badly formatted file and a Checkstyle violation each fail their own step
- [x] A new `.java` file outside the layers fails module placement
- [x] Tested with replayed tool output (ticket 02's fixtures) and, in the opt-in test, with the real tools

## Comments

- **Language seam extensions (`src/core/languages/language.ts`, `src/core/check.ts`):** removed the temporary `checkUnavailable` field and added three optional hooks (`extraIntegrityProblems`, `afterSteps` invoked in a `finally` block after the tool steps loop, and `extraChecks`) so Java's marked `pom.xml` integrity check, `NumenorArchitectureTest.class` cleanup, and `@NullMarked` package check run cleanly through the shared engine without language branching.
- **Step names & parsers (`src/core/languages/java/check.ts`):** Java's five Maven steps are `spotless:check`, `clean test-compile`, `checkstyle:check`, `archunit` (`test -Dgroups=numenor-architecture`), and `mvn test` (`test -DexcludedGroups=numenor-architecture`), followed by `layer packages are @NullMarked`. Compiler diagnostic parsing requires `[CheckName]` starting with an uppercase letter after `:[line,col]` or `:[line]`, matching Error Prone and NullAway while ignoring plain `javac` `-Xlint` categories such as `[deprecation]` or `[unchecked]`. Surefire failure parsing extracts broken `NumenorArchitectureTest.<rule>` names for the step failure summary.
- **`init --java`:** wired `runCheckSteps` and `adoptionCheckSection` into `initJava` as planned in ticket 03's comments.
- **Real Maven / JDK 21 verification:** ran `NUMENOR_E2E=1 npx vitest run test/e2e.test.ts -t "Java"` on OpenJDK 21.0.13 and Maven 3.10.0; the full test passed in 201 s, exercising Spotless, Error Prone, NullAway, Checkstyle, ArchUnit (all layer and denylist rules plus allowed classes), Lombok + MapStruct `*Impl`, OpenAPI generated sources, a project-owned `ProjectArchTest` on `archunit-junit5:1.3.0`, `@NullMarked`, module placement, and `NumenorArchitectureTest.class` cleanup after passing and failing runs.
- **Maven's exit code is not enough (found in review):** with `skipTests`, `maven.test.failure.ignore` or Surefire's `groups`/`includes` in the project's pom, `mvn test` exits 0 although the layer rules did not run or are broken. The `archunit` step therefore passes only when Surefire reports that `NumenorArchitectureTest` ran, with nothing skipped or failed. The profile also pins the compiler's `showWarnings` and the `skip` settings of Checkstyle and Spotless.
