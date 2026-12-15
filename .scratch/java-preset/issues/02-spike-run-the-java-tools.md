# 02: Spike: run the Java tools on a real project

**What to build:** Settle every **(not verified)** item in `docs/research/java-standards.md` that concerns the Maven preset by running the tools (the marks are spread over §1 to §8; §9 summarises the gaps). Gradle, the list of LTS releases, Checkstyle's `google_checks.xml` and SpotBugs are out of scope. Run them on throwaway single-module Maven projects built to cover common project shapes: a Spring Boot 3.5 parent, JDK 21 and JUnit 5 (one copy also on Boot 4 and JUnit 6), Lombok and MapStruct through `annotationProcessorPaths` with `lombok-mapstruct-binding`, OpenAPI-style generated sources under `target/generated-sources`, one project with a tab-indented pom and comments in odd places, one in a subfolder of its repository, one with an existing, older `archunit-junit5` dependency, and a few deliberate violations. The output is the findings, in this ticket's Comments, plus fixtures for later tickets. No change to `src/` or `kit/`.

Running Maven in an agent sandbox: run `export MAVEN_ARGS="-Dmaven.repo.local=$HOME/.m2/repository"` first, so the downloads are kept for the next role, and put every command under a time limit (for example `timeout 300 mvn ...`), because a command that prints nothing for 10 minutes ends the run. Use `mvn` from the path (ADR 0012).

Check, and record the exact command and output for each:

1. A `numenor` profile in `pom.xml` carrying Spotless, Error Prone with NullAway, Checkstyle and ArchUnit: does `mvn -Pnumenor spotless:check`, `test-compile`, `checkstyle:check` and `test` work, and leave plain `mvn package` unchanged? Include a plain `mvn package` straight after a `-Pnumenor` run, without `clean`: does it run the kit's compiled test left in `target/`? Run one step through a project's own `mvnw` too.
2. Spotless: is the list of failing files in its output stable enough to parse? If not, is there a report file?
3. Error Prone and NullAway: are `[CheckName]` diagnostics in a form that can be counted per file and rule? Are the counts complete and repeatable: do findings that are errors by default stop the compile (and does `-XepAllErrorsAsWarnings` or similar avoid it), does `javac`'s default limit of 100 warnings cut the list, and does an incremental build skip the findings of unchanged files? Does `OnlyNullMarked` leave an unmarked legacy package alone and check a `@NullMarked` one? Does `RequireExplicitNullMarking` catch a new unmarked package, how is it enabled, and does it also report every legacy package? (ADR 0013 enables nothing beyond the default checks, so using it would need a decision.)
4. Checkstyle: where is the XML report written (`checkstyle-result.xml`)? Which severity does the kit's config give each rule?
5. ArchUnit: one generated test class using only `archunit` core and `org.junit.jupiter.api` runs on JUnit 5 and 6. Do the four rules of ADR 0015 pass on a clean layout and on a freshly adopted one (only `package-info.java` in each layer, `adapters` included)? Does each fail on its own violation: a core class using `java.io.File`, a core class using an adapter, one adapter using another, a cycle between core packages? Is a core class that uses a legacy class caught, and if not, which rule catches it? What does the core denylist do with `java.io.Serializable`, `java.io.IOException` and `java.net.URI`?
6. Surefire: do `-Dgroups=numenor-architecture` and `-DexcludedGroups=numenor-architecture` split the layer rules from the project's tests? Is a second test source root from a profile (`build-helper-maven-plugin` or other) needed?
7. A `@SuppressWarnings`, `@NullUnmarked`, `// CHECKSTYLE:OFF` and `// spotless:off` added to a file: what do the tools do with each?
8. How `pom.xml` can be edited safely as text: with and without an existing `<profiles>`, with Spring Boot's parent pom, with comments.
9. Wall time of each step on the throwaway project.
10. Error Prone and NullAway together with Lombok and MapStruct: are Lombok-generated and MapStruct-generated classes handled, in either processor order? Do the `-J` flags with a forked compiler work, so no `.mvn/jvm.config` is needed?
11. AOSP formatting: how many files does `spotless:apply` change on a project written in four-space IntelliJ style (expected: most, through import order), and is the result stable?
12. ArchUnit: a generated test using ArchUnit core 1.5.1 next to a project's older `archunit-junit5`: which version resolves, and do both the project's test and the generated one run?
13. Do all the artifacts come from Maven Central alone? Read the `_remote.repositories` files in the local repository.
14. How can `init` tell that JUnit Jupiter is among the dependencies when it comes through `spring-boot-starter-test`?

**Blocked by:** None

**Status:** done

- [x] Every item above has an answer in a Comments section, with output
- [x] `docs/research/java-standards.md` loses the **(not verified)** marks the findings resolve, with the text corrected where a finding disproves it
- [x] Every finding that changes ADRs 0012 to 0015, the spec, the design or tickets 03 to 13 is listed in Comments with the proposed edit (for instance the `ratchetFrom` fallback if Spotless output cannot be parsed). Those files are not edited here: the maintainer decides before ticket 03 starts
- [x] Captured outputs, and the small projects they came from, saved under `test/fixtures/java/` as the replay input for tickets 04 and 05. Not under `test/fixtures/projects/`: `npm run fixtures` adopts every folder there as a Python project
- [x] Generic names only, and no local path, user name or hostname in the fixtures or in this ticket: replace the project folder with `<project>` and the home folder with `<home>`

## Comments

- This ticket is not in the maintainer's original order. It is first after the seam because nothing in the research was run, and tickets 03 to 07 each depend on one of its answers.

### Environment & pinned versions

- **Toolchain:** OpenJDK `21.0.13.0.3`, Apache Maven `3.10.0`, `MAVEN_ARGS="-Dmaven.repo.local=<home>/.m2/repository"`.
- **Kit pins tested:** `spotless-maven-plugin:3.12.0` (`google-java-format:2.0.0`, `AOSP`, `maxLineLength=100`), `error_prone_core:2.53.0`, `nullaway:0.14.4`, `org.jspecify:jspecify:1.0.1`, `maven-checkstyle-plugin:3.6.0` with `checkstyle:14.5.0`, `com.tngtech.archunit:archunit:1.5.1`, `build-helper-maven-plugin:3.6.1`.
- **Project shapes tested (saved under `test/fixtures/java/projects/`, outputs in `test/fixtures/java/captured/`):** Spring Boot `3.5.16` (JUnit `5.12.2`) and `4.2.0` (JUnit `6.1.3`), Lombok + MapStruct `1.6.3` + `lombok-mapstruct-binding:0.2.0` in both processor orders plus classpath-only Lombok, OpenAPI-style generated sources under `target/generated-sources/openapi`, freshly adopted empty layers, deliberate violations, tab-indented pom with odd comments and commented-out `<profiles>`, repository subfolder (`service/`) with `./mvnw`, and existing `archunit-junit5:1.3.0` with project-owned `ProjectArchTest`.

---

### Findings (Items 1–14)

#### 1. `numenor` profile, plain `mvn package` (before and after `-Pnumenor`), JSpecify, and `./mvnw`

- All five `-Pnumenor` steps (`spotless:check`, `clean test-compile`, `checkstyle:check`, `test -Dgroups=numenor-architecture`, `test -DexcludedGroups=numenor-architecture`) succeed on Spring Boot 3.5.16 and 4.2.0.
  - Note on Spotless config: `<target>` is not a valid element inside `<java>` (`Cannot find 'target' in class com.diffplug.spotless.maven.java.Java`); omitting it uses Spotless's default Java source roots (`src/main/java` and `src/test/java`) and skips `target/generated-sources` and `.numenor/`.
- **Plain `mvn package` straight after `-Pnumenor` without `clean`:**
  - Command: `timeout 300 mvn -B -ntp package` (immediately after `mvn -B -ntp -Pnumenor test -DexcludedGroups=numenor-architecture`).
  - With default incremental compilation (`maven-compiler-plugin:3.14.1`), Maven sees `.numenor/arch-test` removed from test source roots, cleans `target/test-classes`, recompiles only `src/test/java`, and runs only the project's tests (`EXIT 0`):
    ```text
    [INFO] --- compiler:3.14.1:testCompile (default-testCompile) @ myapp ---
    [INFO] Recompiling the module because of added or removed source files.
    [INFO] Compiling 1 source file with javac [debug parameters release 21] to target/test-classes
    [INFO] Running com.myapp.core.GreetUseCaseTest
    [INFO] Tests run: 1, Failures: 0, Errors: 0, Skipped: 0
    [INFO] BUILD SUCCESS
    ```
  - **Caveat (and 0-test project crash):** on a project with **no `src/test/java` sources** (`boot3-fresh-adoption`), plain `mvn -B -ntp package` straight after `-Pnumenor` without `clean` **crashes (`EXIT 1`)** because `testCompile` prints `[INFO] No sources to compile` and leaves `target/test-classes/com/myapp/NumenorArchitectureTest.class` on disk while `archunit` is absent from the classpath. The same crash happens on any project if a user runs plain `mvn surefire:test` (skipping `test-compile`) or `mvn package -Dmaven.compiler.useIncrementalCompilation=false` straight after `-Pnumenor`:
    ```text
    [INFO] --- compiler:3.14.1:testCompile (default-testCompile) @ myapp ---
    [INFO] No sources to compile
    [INFO] --- surefire:3.5.6:test (default-test) @ myapp ---
    [ERROR] TestEngine with ID 'junit-jupiter' failed to discover tests
    [ERROR] Failed to execute goal org.apache.maven.plugins:maven-surefire-plugin:3.5.6:test (default-test) on project myapp
    ```
  - Note: isolating `-Pnumenor` into `<directory>${project.basedir}/target/numenor</directory>` avoids leaving `NumenorArchitectureTest.class` in `target/test-classes`, **but breaks ArchUnit's `DO_NOT_INCLUDE_TESTS`** (which matches `.../target/test-classes/...`, not `.../target/numenor/test-classes/...`, causing `GreetUseCaseTest` to be imported and fail the layer rules). Keeping standard `target/` and deleting `target/test-classes/<package>/NumenorArchitectureTest.class` after the arch step avoids both problems.
- **Critical finding — `org.jspecify:jspecify` under plain `mvn package`:**
  - Spring Boot `4.2.0` (`spring-core:7.1.0`) brings `org.jspecify:jspecify:1.0.1` transitively (`compile` scope), so plain `mvn package` passes with `@NullMarked` in `package-info.java`.
  - Spring Boot `3.5.16` does **not** include JSpecify. Without `org.jspecify:jspecify` in main `<dependencies>`, plain `mvn -B -ntp compile` fails (`EXIT 1`):
    ```text
    [ERROR] <project>/src/main/java/com/myapp/core/package-info.java:[4,32] package org.jspecify.annotations does not exist
    [ERROR] <project>/src/main/java/com/myapp/core/package-info.java:[1,2] cannot find symbol
    [ERROR]   symbol: class NullMarked
    ```
  - Adding `jspecify` only inside `<profile><id>numenor</id>` does **not** fix plain `mvn package`.
- **`./mvnw` in a repository subfolder (`subfolder-repo/service`):**
  - Command: `timeout 300 ./mvnw -B -ntp -Pnumenor spotless:check` -> `EXIT 0`, `[INFO] Spotless.Java is keeping 12 files clean - 0 needs changes to be clean...`, `BUILD SUCCESS`.
  - Command: `timeout 300 ./mvnw -B -ntp -Pnumenor checkstyle:check` (with 1 violation) -> `EXIT 1`, `There is 1 error reported by Checkstyle 14.5.0 with .numenor/checkstyle.xml ruleset.`

#### 2. Spotless: output parseability, report files, and `ratchetFrom`

- **`spotless:check` output is not parseable for a full-repo baseline.** Spotless writes **no report file** (only `target/spotless-index`, an internal cache of clean files).
- Bytecode inspection (`javap` on `spotless-lib-extra:4.12.0`) confirms `com.diffplug.spotless.extra.integration.DiffMessageFormatter` hardcodes `MAX_FILES_TO_LIST = 10` (after a ~50-line diff budget):
  - With 12 failing files: prints diffs for 5 files and lists the remaining 7 under `Violations also present in:`.
  - With 32 failing files (`timeout 300 mvn -B -ntp -Pnumenor spotless:check`, `EXIT 1`): prints diffs for 5 files and **drops all 27 remaining file paths**:
    ```text
    [INFO] Spotless.Java is keeping 42 files clean - 32 needs changes to be clean, 10 were already clean, 0 were skipped because caching determined they were already clean
    [ERROR] Failed to execute goal com.diffplug.spotless:spotless-maven-plugin:3.12.0:check (default-cli) on project myapp: The following files had format violations:
    [ERROR]     src/main/java/com/myapp/legacy/Unf30.java
    ... (diffs for Unf30..Unf26) ...
    [ERROR]     ... (5 more lines that didn't fit)
    [ERROR] Violations also present in 27 other files.
    [ERROR] Run 'mvn spotless:apply' to fix these violations.
    ```
  - No `spotless:check` parameter was found that raises this limit or emits a machine-readable file list.
- **A complete list is available from `spotless:apply` on a copy.** On a copy of `boot3-clean` with 32 unformatted files, committed in a throwaway git repository:
  - `mvn -B -ntp -Pnumenor spotless:check` -> `EXIT 1`, 5 files shown, `Violations also present in 27 other files.`
  - `mvn -B -ntp -Pnumenor spotless:apply` -> `EXIT 0`, then `git diff --name-only` lists all 32 files.
- **`ratchetFrom` fallback verified (including in a subfolder repo):**
  - Configured `<ratchetFrom>main</ratchetFrom>` in `subfolder-repo/service/pom.xml` with an unformatted `UntouchedBadFormat.java` committed on `main`:
    - On `main`: `timeout 300 mvn -B -ntp -Pnumenor spotless:check` -> `EXIT 0` (`BUILD SUCCESS`, untouched file skipped).
    - On feature branch with new unformatted `NewBad.java`: `timeout 300 mvn -B -ntp -Pnumenor spotless:check` -> `EXIT 1`, reports only `src/main/java/com/myapp/core/NewBad.java` (`Spotless.Java is keeping 1 files clean - 1 needs changes to be clean`).
  - **It depends on the checkout** (`mvn -B -ntp -Pnumenor spotless:check` on a feature branch):
    - `<ratchetFrom>main</ratchetFrom>` in a clone with `origin/main` but no local `main` -> `EXIT 1`, `No such reference 'main'`.
    - `<ratchetFrom>origin/main</ratchetFrom>` in the same full clone -> `EXIT 0`.
    - `<ratchetFrom>origin/main</ratchetFrom>` in a `--depth 1` clone of the feature branch -> `EXIT 1`, `No such reference 'origin/main'`.

#### 3. Error Prone and NullAway: diagnostics, limits, incremental builds, `OnlyNullMarked`, `RequireExplicitNullMarking`

- **JDK 21 mandatory flag:** Error Prone `2.53.0` on JDK 21 **requires** `-XDaddTypeAnnotationsToSymbol=true`; without it, `javac` fails immediately (`EXIT 1`):
  ```text
  Caused by: com.google.errorprone.InvalidCommandLineOptionException: -XDaddTypeAnnotationsToSymbol=true is required by Error Prone on JDK 21
  ```
- **Diagnostic format:** parseable per file and rule, with either `[line,col]` or `[line]` (without column, observed on `NumenorArchitectureTest.java:[14]`):
  ```text
  [WARNING] <project>/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:[16,23] [InvalidPatternSyntax] Invalid syntax used for a regular expression: Unclosed character class near index 8
  [WARNING] <project>/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:[28,23] [ArrayEquals] Reference equality used to compare arrays
  [WARNING] <project>/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:[37,8] [NullAway] returning @Nullable expression from method with @NonNull return type
  [WARNING] <project>/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:[47,20] [NullAway] dereferenced expression 'maybe' is @Nullable
  [WARNING] <project>/src/main/java/com/myapp/core/WarnIssues.java:[22,18] [MissingOverride] toString overrides method in Object; expected @Override
  ```
- **Default-ERROR checks vs `-XepAllErrorsAsWarnings`:**
  - Without `-XepAllErrorsAsWarnings`, default-ERROR checks (`InvalidPatternSyntax`, `ArrayEquals`) fail `default-compile` (`EXIT 1`) **before `testCompile` runs**, and Maven prints each `[ERROR]` line **twice** (once under `COMPILATION ERROR :` and again in the MojoFailureException summary).
  - With `-XepAllErrorsAsWarnings`, all Error Prone findings become single `[WARNING]` lines, `compile` and `testCompile` both run to completion (`EXIT 0`), and real `javac` syntax/type errors still fail compilation.
  - Note: NullAway emits `[WARNING]` by default; because nullness is not baselined in `lint.json`, `numenor check` should treat any `[NullAway]` diagnostic as an unbaselined failure (or pass `-Xep:NullAway:ERROR` after `-XepAllErrorsAsWarnings`, though that would stop before `testCompile`).
- **`javac`'s 100-warning cap:** verified with 120 `[MissingOverride]` findings in `ManyOverrides.java`:
  - Without `-Xmaxwarns`: `MissingOverride count=96, total diagnostic [WARNING] lines=100` (truncated at 100!).
  - With `<arg>-Xmaxwarns</arg><arg>10000</arg>`: `MissingOverride count=121, total diagnostic [WARNING] lines=125` (complete!).
- **Incremental build skips findings:**
  - Running `timeout 300 mvn -B -ntp -Pnumenor test-compile` a second time (or right after plain `mvn package`) prints:
    ```text
    [INFO] --- compiler:3.14.1:compile (default-compile) @ myapp ---
    [INFO] Nothing to compile - all classes are up to date.
    ```
    and emits **0 warnings**. Even `-Dmaven.compiler.useIncrementalCompilation=false` still prints `Nothing to compile - all classes are up to date.` because Maven checks file timestamps. `mvn -B -ntp -Pnumenor clean test-compile` is required for repeatable counts.
- **`OnlyNullMarked`:** verified (`-XepOpt:NullAway:OnlyNullMarked=true`):
  - Reports both `[NullAway]` issues in `@NullMarked` `com.myapp.core.ErrorProneAndNullIssues`.
  - Emits **0** `[NullAway]` warnings for identical null return / `@Nullable` dereference in unmarked `com.myapp.legacy.LegacyService`, and **0** for unmarked subpackage `com.myapp.core.unmarkedsub.SubClass` (confirming JSpecify packages are non-hierarchical).
  - OpenAPI generated file (`target/generated-sources/openapi/.../bad_openapi_dto.java`, containing real default Error Prone findings `InvalidPatternSyntax` and `MissingOverride`) produced **0** Error Prone / NullAway diagnostics with `-XepDisableWarningsInGeneratedCode -XepExcludedPaths:.*/target/generated-sources/.*`, both with and without `@Generated`.
- **`RequireExplicitNullMarking`:**
  - Enabled via `-Xep:RequireExplicitNullMarking:WARN` (or `:ERROR`).
  - Catches the new unmarked subpackage (`com.myapp.core.unmarkedsub.SubClass`), **and also reports every unmarked legacy top-level class AND unmarked test class (`NumenorArchitectureTest.java`)**:
    ```text
    [WARNING] <project>/src/main/java/com/myapp/core/unmarkedsub/SubClass.java:[4,7] [RequireExplicitNullMarking] Top-level classes must either be directly annotated with @NullMarked/@NullUnmarked, be in a package that is explicitly @NullMarked/@NullUnmarked, or be in a module that is explicitly @NullMarked.
    [WARNING] <project>/src/main/java/com/myapp/legacy/LegacyService.java:[6,7] [RequireExplicitNullMarking] ...
    [WARNING] <project>/src/main/java/com/myapp/legacy/checkstyle_violations.java:[3,7] [RequireExplicitNullMarking] ...
    [WARNING] <project>/.numenor/arch-test/com/myapp/NumenorArchitectureTest.java:[14] [RequireExplicitNullMarking] ...
    ```

#### 4. Checkstyle: XML report path, severities, and `target/generated-sources`

- **Command:** `timeout 300 mvn -B -ntp -Pnumenor generate-sources checkstyle:check` (`EXIT 1` on violations, `EXIT 0` on clean).
- **XML report location:** `target/checkstyle-result.xml` (default `outputFile` of `maven-checkstyle-plugin:3.6.0`).
- **Severities:** Every rule in the kit's `checkstyle.xml` (`PackageName`, `TypeName`, `MethodName`, `ParameterName`, `LocalVariableName`, `MemberName`, `ConstantName`, `MissingJavadocType`, `MissingJavadocMethod`, `CyclomaticComplexity`, `ParameterNumber`, `MethodLength`) emits `severity="error"` both with explicit `<property name="severity" value="error"/>` on `Checker` and by default when omitted:
  ```xml
  <?xml version="1.0" encoding="UTF-8"?>
  <checkstyle version="14.5.0">
  <file name="<project>/src/main/java/com/myapp/legacy/checkstyle_violations.java">
  <error line="3" column="1" severity="error" message="Missing a Javadoc comment for &apos;checkstyle_violations&apos;." source="com.puppycrawl.tools.checkstyle.checks.javadoc.MissingJavadocTypeCheck"/>
  <error line="8" column="5" severity="error" message="Cyclomatic Complexity is 14 (max allowed is 12)." source="com.puppycrawl.tools.checkstyle.checks.metrics.CyclomaticComplexityCheck"/>
  ...
  ```
- **Generated sources caveat:** When `generate-sources` runs before `checkstyle:check` (so `build-helper` or `openapi-generator-maven-plugin` adds `target/generated-sources/...` to `compileSourceRoots`), Checkstyle **audits** `target/generated-sources/openapi/.../bad_openapi_dto.java` (4 errors). Adding `<module name="BeforeExecutionExclusionFileFilter"><property name="fileNamePattern" value="[/\\]target[/\\]generated-sources[/\\]"/></module>` to `.numenor/checkstyle.xml` cleanly excludes it (`bad_openapi_dto in XML?: False`).

#### 5. ArchUnit: JUnit 5 & 6, fresh adoption, violation probes, core -> legacy, and `Serializable`/`IOException`/`URI`

- **JUnit 5 and JUnit 6:** One `NumenorArchitectureTest.java` using only `com.tngtech.archunit:archunit:1.5.1` and `org.junit.jupiter.api.{Tag,Test}` passes identically on both Spring Boot 3.5.16 (JUnit 5.12.2) and Spring Boot 4.2.0 (JUnit 6.1.3):
  - Command: `timeout 300 mvn -B -ntp -Pnumenor test -Dgroups=numenor-architecture` -> `EXIT 0`, `Tests run: 5, Failures: 0, Errors: 0, Skipped: 0`.
- **Freshly adopted layout (only `@NullMarked` `package-info.java` in `core`, `adapters`, `entrypoints` + legacy class):**
  - **Without `.allowEmptyShould(true)`:** `EXIT 1` — 3 of 5 tests fail (`corePackagesAreFreeOfCycles`, `adaptersDoNotDependOnEachOther`, `noClassesDirectlyInAdaptersPackage`) with `java.lang.AssertionError: Rule '...' failed to check any classes.`
  - **With `.allowEmptyShould(true)`:** `EXIT 0`, `Tests run: 5, Failures: 0, Errors: 0, Skipped: 0`.
- **Individual violation probes (`timeout 300 mvn -B -ntp -Pnumenor clean test -Dgroups=numenor-architecture`):**
  - Core using `java.io.File` -> `EXIT 1` (`coreDoesNotDependOnOutsideWorld` violated 2 times).
  - Core using an adapter -> `EXIT 1` (`layersRespectDependencyDirection` violated 1 time).
  - Adapter `http` using adapter `memory` -> `EXIT 1` (`adaptersDoNotDependOnEachOther` violated 1 time).
  - Class directly in `com.myapp.adapters` -> `EXIT 1` (`noClassesDirectlyInAdaptersPackage` violated 1 time).
  - Cycle between `com.myapp.core.alpha` and `com.myapp.core.beta` -> `EXIT 1` (`corePackagesAreFreeOfCycles` violated 1 time).
  - `@Service` (`org.springframework.stereotype`) and `org.slf4j.Logger` in `core` -> `EXIT 0` (pass).
- **Core class using a legacy class (`com.myapp.legacy.LegacyHelper`):**
  - **NOT caught** by the four rules as drafted (`EXIT 0`, `Tests run: 5, Failures: 0`), because `layeredArchitecture().consideringOnlyDependenciesInLayers()` ignores classes outside the three declared layers.
  - **Caught** (`EXIT 1`, `was violated (1 times): Method <com.myapp.core.CoreUsesLegacy.s()> calls method <com.myapp.legacy.LegacyHelper.help()>`) by adding:
    ```java
    noClasses()
        .that().resideInAPackage(BASE + ".core..")
        .should().dependOnClassesThat(
            JavaClass.Predicates.resideInAPackage(BASE + "..")
                .and(JavaClass.Predicates.resideOutsideOfPackage(BASE + ".core..")))
        .allowEmptyShould(true)
    ```
- **Core denylist on `java.io.Serializable`, `java.io.IOException`, and `java.net.URI`:**
  - All three **FAIL** `coreDoesNotDependOnOutsideWorld` (`EXIT 1`): `java.io..` matches `Serializable` (1 violation) and `IOException` (2 violations), and `java.net..` matches `URI` (2 violations).
  - Note: a custom domain exception `public class DomainException extends RuntimeException` in `core` **PASSES** (`EXIT 0`) because `Serializable` is inherited indirectly through `RuntimeException` and is not a direct bytecode dependency of `DomainException`.

#### 6. Surefire: `groups` / `excludedGroups` and second test source root

- `-Dgroups=numenor-architecture` runs **only** `NumenorArchitectureTest` (`Tests run: 5`), and `-DexcludedGroups=numenor-architecture` runs **only** the project's tests (`Tests run: 1` on `boot3-clean`; `Tests run: 2` including `ProjectArchTest` on `older-archunit`), on both JUnit 5 and JUnit 6.
- When a project has **0 tests** of its own (`boot3-fresh-adoption`), `mvn -B -ntp -Pnumenor test -DexcludedGroups=numenor-architecture` exits **`0`** (`Tests run: 0, Failures: 0, Errors: 0, Skipped: 0`, `BUILD SUCCESS`).
- **Second test source root:** Yes, `build-helper-maven-plugin:3.6.1` (`add-test-source` bound to `generate-test-sources`, adding `.numenor/arch-test`) is needed so `.numenor/arch-test/com/myapp/NumenorArchitectureTest.java` compiles alongside `src/test/java` without replacing `<testSourceDirectory>`.

#### 7. Suppressions (`@SuppressWarnings`, `@NullUnmarked`, `// CHECKSTYLE:OFF`, `// spotless:off`)

Tested in `SuppressionProbe.java` inside `@NullMarked` package `com.myapp.core`:
- `@SuppressWarnings("ArrayEquals")` -> **suppresses** Error Prone (`0` diagnostics on `SuppressionProbe.java`).
- `@SuppressWarnings("NullAway")` -> **suppresses** NullAway (`0` diagnostics).
- `@NullUnmarked` on a method inside `@NullMarked` package -> **suppresses** NullAway (`0` diagnostics on `s.length()` with `@Nullable String s`).
- `// CHECKSTYLE:OFF` -> **ignored** by Checkstyle when `SuppressionCommentFilter` is omitted from `.numenor/checkstyle.xml` (all 3 violations inside the block — `MissingJavadocMethod`, `MethodName`, `ParameterNumber` — are still reported).
- `// spotless:off` -> **ignored** by Spotless by default (because `<toggleOffOn/>` is not configured; `SuppressionProbe.java` still fails `spotless:check` on the unformatted line inside `// spotless:off`).
- Even though Checkstyle and Spotless ignore those comments under kit defaults, keeping all of them in ticket 06's loosening guard prevents a project or agent from adding them silently.

#### 8. Safe `pom.xml` text editing

- Tested on: (a) 4-space Spring Boot 3.5 and 4.2 poms, (b) tab-indented pom with no `<profiles>`, comments before/inside/after `<project>`, inline comments, and a **commented-out `<!-- <profiles>...</profiles> -->` block**, and (c) tab-indented pom with an existing `<profiles>` block and comments inside it. All passed `mvn -B -ntp -Pnumenor spotless:check` and plain `mvn -B -ntp package` (`EXIT 0`).
- **Required rules for safe text editing:**
  1. **Skip XML comments (`<!-- ... -->`) before searching** for `<profiles>`, `</profiles>`, or `</project>`. A naive string search matches commented-out `<profiles>` blocks and injects XML inside a comment, breaking POM parsing (reproduced and verified during the spike).
  2. Detect the project's indent unit from top-level children of `<project>` (`\t` vs 2 or 4 spaces) and indent the template with that unit.
  3. If an active `<profiles>` element exists (outside comments), insert/replace the `<!-- numenor:start -->...<!-- numenor:end -->` block directly before `</profiles>`. Otherwise insert `<profiles>\n...\n</profiles>` directly before `</project>`.
  4. Never rewrite outside the marked region; refuse if `<profiles>` or `</project>` cannot be unambiguously located or if mismatched markers exist.
  5. Spring Boot's parent pom requires no special handling: profile plugins merge cleanly with parent `<pluginManagement>`, using `combine.children="append"` on `<compilerArgs>` and `<annotationProcessorPaths>`.

#### 9. Wall time of each step on `boot3-clean` (warm `.m2/repository`, 11 main + 1 test source files)

| Step | Command | Exit | Wall time | Maven total time |
|---|---|---:|---:|---:|
| Format check | `mvn -B -ntp -Pnumenor spotless:check` | 0 | 2.58 s | 1.47 s |
| Clean compile + EP + NullAway | `mvn -B -ntp -Pnumenor clean test-compile` | 0 | 7.87 s | 6.75 s |
| Incremental compile (no-op) | `mvn -B -ntp -Pnumenor test-compile` | 0 | 2.70 s | 1.56 s |
| Checkstyle | `mvn -B -ntp -Pnumenor checkstyle:check` | 0 | 3.34 s | 2.21 s |
| ArchUnit rules | `mvn -B -ntp -Pnumenor test -Dgroups=numenor-architecture` | 0 | 5.05 s | 3.83 s |
| Project tests | `mvn -B -ntp -Pnumenor test -DexcludedGroups=numenor-architecture` | 0 | 3.49 s | 2.32 s |
| Plain package (after `-Pnumenor`, no clean) | `mvn -B -ntp package` | 0 | 4.49 s | 3.29 s |

Total wall time for the 5 check steps (with `clean test-compile`): **~22.3 s** (~16.6 s Maven time).

#### 10. Error Prone + NullAway with Lombok, MapStruct, and `-J` flags

- **Processor Order A** (`lombok` -> `lombok-mapstruct-binding` -> `mapstruct-processor`, with `error_prone_core` + `nullaway` appended via `<annotationProcessorPaths combine.children="append">`): `timeout 300 mvn -B -ntp -Pnumenor clean test` -> `EXIT 0` (`Tests run: 6, Failures: 0`). `GreetingMapperImpl.java` is generated with `@Generated(value = "org.mapstruct.ap.MappingProcessor", ...)` and produces 0 Error Prone / NullAway warnings even though its package `com.myapp.adapters.memory` is `@NullMarked` and its generated method contains `if ( greeting == null ) { return null; }`.
- **Processor Order B** (`mapstruct-processor` -> `lombok` -> `lombok-mapstruct-binding`, with EP + NullAway appended): `timeout 300 mvn -B -ntp -Pnumenor clean test` -> `EXIT 0` (`Tests run: 6, Failures: 0`).
- **Critical edge case — Lombok only in `<dependencies>` (no `<annotationProcessorPaths>` in project pom):**
  - Plain `mvn -B -ntp test` passes (`EXIT 0`), because `javac` discovers Lombok on the classpath.
  - `mvn -B -ntp -Pnumenor clean test-compile` **fails (`EXIT 1`)** with `cannot find symbol` on Lombok-generated `getRecipient()` / `builder()`, because setting `<annotationProcessorPaths>` in the `numenor` profile disables classpath processor discovery in `javac`.
- **`-J` flags with `<fork>true</fork>`:** All 8 `-J--add-exports=...` and 2 `-J--add-opens=...` flags work cleanly with `<fork>true</fork>` and **no `.mvn/jvm.config`**. (Maven prints a harmless `[WARNING] Unable to autodetect 'javac' path, using 'javac' from the environment.`)

#### 11. AOSP formatting on 4-space IntelliJ-style code

- Tested on 6 realistic 4-space IntelliJ-style Java files (`Order`, `OrderRepository`, `OrderService`, `InMemoryOrderRepository`, `OrderCli`, `OrderServiceTest`):
  - Before apply: `timeout 300 mvn -B -ntp -Pnumenor spotless:check` -> `EXIT 1`, **6 of 6 files** fail.
  - After 1st `spotless:apply`: `6 files changed, 17 insertions(+), 33 deletions(-)` — changes are **only** import sorting (single ASCII block, no blank line before `java.*`), collapsing single-line Javadocs (`/** ... */`), and wrapping lines over 100 columns; four-space body indentation is untouched.
  - Subsequent `spotless:check`: `EXIT 0` (`0 needs changes to be clean`).
  - 2nd `spotless:apply`: **100% identical** (`2nd spotless:apply identical to 1st?: True`) — completely stable/idempotent.

#### 12. Older `archunit-junit5:1.3.0` next to `archunit:1.5.1`

- Project with `com.tngtech.archunit:archunit-junit5:1.3.0` (`scope=test`) and its own `@AnalyzeClasses` / `@ArchTest` `ProjectArchTest`, plus `com.tngtech.archunit:archunit:1.5.1` in `<profile><id>numenor</id>`:
  - `timeout 300 mvn -B -ntp -Pnumenor dependency:tree -Dincludes=com.tngtech.archunit:*` resolves **`archunit:1.5.1`** (direct dependency in profile beats transitive `archunit:1.3.0`):
    ```text
    com.myapp:myapp:jar:0.1.0-SNAPSHOT
    +- com.tngtech.archunit:archunit-junit5:jar:1.3.0:test
    |  +- com.tngtech.archunit:archunit-junit5-api:jar:1.3.0:test
    |  \- com.tngtech.archunit:archunit-junit5-engine:jar:1.3.0:test
    |     \- com.tngtech.archunit:archunit-junit5-engine-api:jar:1.3.0:test
    \- com.tngtech.archunit:archunit:jar:1.5.1:test
    ```
  - Even if the project also declares `com.tngtech.archunit:archunit:1.3.0` directly in main `<dependencies>`, the active profile's `1.5.1` still wins in Maven 3.10.0.
  - Both suites run and pass:
    - `-Pnumenor test -Dgroups=numenor-architecture`: `Tests run: 5, Failures: 0` (`NumenorArchitectureTest`).
    - `-Pnumenor test -DexcludedGroups=numenor-architecture`: `Tests run: 2, Failures: 0` (`GreetUseCaseTest` + `ProjectArchTest`).
    - Plain `mvn test`: `Tests run: 2, Failures: 0` (`GreetUseCaseTest` + `ProjectArchTest`).

#### 13. Maven Central only (`_remote.repositories`)

- Audited all `_remote.repositories` files in `<home>/.m2/repository` after running every tool on Boot 3.5 and Boot 4.2:
  - Result: **`{'central': 1009}`, 0 non-central entries.** Every single kit plugin, library, and transitive dependency came from Maven Central alone.
  - Note: `checkstyle:check` logs a harmless `[WARNING] Could not transfer metadata /.meta/prefixes.txt from/to jvnet-nexus-releases (https://maven.java.net/content/repositories/releases/): ... PKIX path building failed` caused by a legacy transitive parent POM (`net/java/jvnet-parent/5/jvnet-parent-5.pom`), not by any non-Central artifact download.

#### 14. Detecting JUnit Jupiter through `spring-boot-starter-test`

- Command: `timeout 300 mvn -B -ntp dependency:tree -Dincludes=org.junit.jupiter:*,org.jspecify:*` (~2.7–3.1 s).
- Boot 3.5.16 output:
  ```text
  [INFO] com.myapp:myapp:jar:0.1.0-SNAPSHOT
  [INFO] +- org.jspecify:jspecify:jar:1.0.1:compile
  [INFO] \- org.springframework.boot:spring-boot-starter-test:jar:3.5.16:test
  [INFO]    \- org.junit.jupiter:junit-jupiter:jar:5.12.2:test
  [INFO]       +- org.junit.jupiter:junit-jupiter-api:jar:5.12.2:test
  [INFO]       +- org.junit.jupiter:junit-jupiter-params:jar:5.12.2:test
  [INFO]       \- org.junit.jupiter:junit-jupiter-engine:jar:5.12.2:test
  ```
- Boot 4.2.0 output:
  ```text
  [INFO] com.myapp:myapp:jar:0.1.0-SNAPSHOT
  [INFO] \- org.springframework.boot:spring-boot-starter-test:jar:4.2.0:test
  [INFO]    +- org.junit.jupiter:junit-jupiter:jar:6.1.3:test
  [INFO]    |  +- org.junit.jupiter:junit-jupiter-api:jar:6.1.3:test
  [INFO]    |  +- org.junit.jupiter:junit-jupiter-params:jar:6.1.3:test
  [INFO]    |  \- org.junit.jupiter:junit-jupiter-engine:jar:6.1.3:test
  [INFO]    \- org.springframework:spring-core:jar:7.1.0:compile
  [INFO]       \- org.jspecify:jspecify:jar:1.0.1:compile
  ```
- Checking for `org.junit.jupiter:junit-jupiter-api:` reliably detects JUnit Jupiter whether declared directly or transitively via `spring-boot-starter-test` (5.x or 6.x), and the same single invocation detects `org.jspecify:jspecify:` on the compile classpath.

---

### Proposed edits to ADRs 0012–0015, spec, design, and tickets 03–13 (for maintainer decision before ticket 03)

None of the files below were edited in this ticket.

**Decided (2026-12-15):** all nine are accepted and applied to the ADRs, the spec, the design and tickets 03, 04, 05, 09 and 11. The open choices: `init` refuses a project without JSpecify (2), and the core may use `java.net.URI` and `java.io.Serializable` (5). One change to a proposal: the compiled architecture test is deleted after the last Maven step, not after the architecture step, because the project's tests also run with the profile and can compile it again (7).

1. **Keep `.numenor-baseline/format.json`, and read the file list from `spotless:apply` on a copy** (affects **ADR 0014**, **design.md** §3, **tickets 04, 05**):
   - *Why:* `spotless:check` writes no report file and drops file paths once >10 overflow files fail (`Violations also present in 27 other files.`), so its output cannot give a complete list. `spotless:apply` on a copy followed by `git diff --name-only` can: it listed all 32 of 32 failing files (item 2).
   - *Proposed edit:* Keep ADR 0014's format baseline and its stale-entry check. Replace its "not verified" paragraph with this method: copy the project without `target/`, commit the copy in a throwaway git repository, run `spotless:apply` there, and read the changed files. The project's own files are never rewritten.
   - *Fallback, not recommended:* `<ratchetFrom>`. It has no stale entry and checks nothing on the base branch itself (ADR 0014), and it depends on how CI checks out the project: `main` fails when only `origin/main` exists, and `origin/main` fails in a shallow clone (item 2). If it is chosen anyway, use `origin/<baseBranch>` and require CI to fetch that branch with its history.
2. **`org.jspecify:jspecify` requirement on Spring Boot 3.5 / non-Boot-4 projects** (affects **ADR 0012**, **ADR 0013**, **spec** "`init --java`", **tickets 03, 09**):
   - *Why:* `init` writes `@NullMarked` `package-info.java` files under `src/main/java`. Boot 4.2 provides `org.jspecify:jspecify:1.0.1` transitively, but Boot 3.5 does not — plain `mvn compile` fails without it.
   - *Proposed edit:* Check `org.jspecify:jspecify:` in `init`'s `dependency:tree` call. Recommended: refuse with the exact dependency snippet to add (preserving ADR 0012's "never touches project dependencies", matching JUnit Jupiter). Alternative: let `init` add `org.jspecify:jspecify:1.0.1` (`compile` or `optional`) to `<dependencies>`.
3. **Error Prone compiler flags and clean compile step** (affects **ADR 0012**, **ADR 0013**, **ADR 0014**, **spec** "Check steps", **design.md** §3, **tickets 03, 04, 05**):
   - *Why:* Error Prone 2.53.0 on JDK 21 requires `-XDaddTypeAnnotationsToSymbol=true` (OpenJDK 21.0.8+); complete/repeatable counts require `-XepAllErrorsAsWarnings`, `-Xmaxwarns 10000`, and `clean test-compile` (otherwise default-ERROR checks abort before `testCompile`, `javac` truncates at 100 warnings, and incremental builds emit 0 warnings). Also note diagnostics use `[line,col]` or `[line]`, and `[NullAway]` is a `[WARNING]` by default.
   - *Proposed edit:* Pin those flags in `kit/java/` (ticket 03), run `clean test-compile` for the Error Prone step (ticket 04), and in the parser (tickets 04–05) match both `:[line,col]` and `:[line]` and treat any `[NullAway]` finding as a 0-baseline failure (never baselined in `lint.json`).
4. **Classpath-only Lombok / annotation processors without `<annotationProcessorPaths>`** (affects **ADR 0012**, **ADR 0013**, **spec** "`init --java`", **tickets 03, 11**):
   - *Why:* Adding `<annotationProcessorPaths>` in the `numenor` profile disables `javac` classpath processor discovery, breaking compilation for projects that list Lombok only in `<dependencies>`.
   - *Proposed edit:* Document this in ADR 0012/0013 and have `init --java` check for Lombok/MapStruct in dependencies when `pom.xml` has no `<annotationProcessorPaths>`, refusing with instructions to configure `<annotationProcessorPaths>` first.
5. **ArchUnit rules: `allowEmptyShould(true)`, core-to-legacy rule, and `java.net.URI` / `java.io.Serializable`** (affects **ADR 0015**, **design.md** §2, **tickets 03, 04**):
   - *Why:* Fresh adoption fails 3 of 5 ArchUnit tests without `.allowEmptyShould(true)`. `layeredArchitecture().consideringOnlyDependenciesInLayers()` misses `core -> legacy` dependencies. `java.io..` and `java.net..` reject `java.io.Serializable`, `java.io.IOException`, and `java.net.URI` (while `extends RuntimeException` passes).
   - *Proposed edit:* Add `.allowEmptyShould(true)` to every generated ArchUnit rule; add the 5th rule forbidding `BASE.core..` from depending on `BASE..` outside `BASE.core..` (catching `core -> legacy`); decide whether `java.net.URI` and `java.io.Serializable` should be excepted from the `java.net..` / `java.io..` denylist (`IOException` stays banned).
6. **Checkstyle `BeforeExecutionExclusionFileFilter` for `target/generated-sources`** (affects **ADR 0013**, **design.md** §3, **tickets 03, 04**):
   - *Why:* `checkstyle:check` audits `target/generated-sources/...` whenever `generate-sources` has added it as a compile source root.
   - *Proposed edit:* Include `<module name="BeforeExecutionExclusionFileFilter"><property name="fileNamePattern" value="[/\\]target[/\\]generated-sources[/\\]"/></module>` in `kit/java/checkstyle.xml` (ticket 03).
7. **Post-`-Pnumenor` cleanup of `NumenorArchitectureTest.class`** (affects **ADR 0012**, **design.md** §3, **ticket 04**):
   - *Why:* Leftover `target/test-classes/<package>/NumenorArchitectureTest.class` crashes plain `mvn package` on projects with no `src/test/java` sources (`No sources to compile` does not wipe `target/test-classes`), as well as plain `mvn surefire:test` or non-incremental `mvn package` on any project, and moving `<directory>` to `target/numenor` breaks ArchUnit's `DO_NOT_INCLUDE_TESTS`.
   - *Proposed edit:* Have `numenor check` delete `target/test-classes/<package>/NumenorArchitectureTest.class` after the architecture step completes (ticket 04).
8. **Detecting a new unmarked package under a layer** (affects **ADR 0013**, **ADR 0014**, **tickets 04, 05**):
   - *Why:* `OnlyNullMarked` silently skips an unmarked subpackage under `core/`, while `RequireExplicitNullMarking` is an extra Error Prone check that also flags every legacy class and test class.
   - *Proposed edit:* For ticket 04's "new unmarked package fails its own step", check directly in Númenor's placement/layer step that every package directory with `.java` files under `src/main/java/<base>/{core,adapters,entrypoints}` contains a `@NullMarked` `package-info.java` (keeps ADR 0013's default-checks-only rule and avoids baselining legacy classes).
9. **Comment-aware `pom.xml` text editing** (affects **ticket 03**):
   - *Why:* Commented-out `<!-- <profiles>...</profiles> -->` traps naive substring search.
   - *Proposed edit:* Require ticket 03's pom text editor to mask XML comments (`<!-- ... -->`) before locating `<profiles>`, `</profiles>`, and `</project>`, and test against `test/fixtures/java/projects/tab-comments-pom/pom.xml`.

### Fixtures saved

- `test/fixtures/java/projects/`: 8 generic Maven projects (`boot3-clean`, `boot4-junit6`, `boot3-fresh-adoption`, `boot3-violations`, `tab-comments-pom`, `subfolder-repo`, `older-archunit`, `lombok-order-b`).
- `test/fixtures/java/captured/`: `java-tools.json`, `checkstyle-result-clean.xml`, `checkstyle-result-violations.xml`.
- Verified with automated scan: 0 local paths, usernames, or hostnames in `test/fixtures/java/` or this ticket.
